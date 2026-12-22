import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryTextCache } from '../src/cache';
import type { HttpGet } from '../src/data-source';
import { isPathInside, resolveExternalFilePath } from '../src/paths';
import { loadPhotoData } from '../src/photo-source';
import { isPublicPickerCard, normalizeCardsIndex } from '../src/cards';
import { normalizePhotoManifest } from '../src/photos';
import { isSecureTokenEndpoint, sanitizeSafeUrl } from '../src/security';

const FALLBACK = 'https://raw.githubusercontent.com/example/astro-book/main/src/data/photos.json';

function tempDirs() {
    const root = mkdtempSync(join(tmpdir(), 'abp-boundary-'));
    const vault = join(root, 'vault');
    const outside = join(root, 'outside');
    mkdirSync(vault, { recursive: true });
    mkdirSync(outside, { recursive: true });
    return { root, vault, outside };
}

const manifest = {
    albums: [{ id: 'a1', slug: 'jieqi', title: '节气' }],
    photos: [
        {
            id: 'ph1',
            albumIds: ['a1'],
            albumSlugs: ['jieqi'],
            width: 1,
            height: 1,
            visibility: 'public',
            thumbUrl: 'https://photos.996288.xyz/p/thumb.webp'
        }
    ]
};

describe('令牌文件路径边界（Vault 外才允许读取）', () => {
    it('相对路径 .obsidian/token.json 命中 Vault 内时拒绝', async () => {
        const { vault } = tempDirs();
        const result = await resolveExternalFilePath('.obsidian/token.json', { vaultBase: vault });
        expect(result.path).toBe('');
        expect(result.error).toContain('Vault');
    });

    it('Vault 内的绝对路径与符号链接目标均拒绝', async () => {
        const { vault, outside } = tempDirs();
        const insideFile = join(vault, 'token.json');
        writeFileSync(insideFile, 'secret');
        expect((await resolveExternalFilePath(insideFile, { vaultBase: vault })).path).toBe('');

        const link = join(outside, 'link-to-inside.json');
        symlinkSync(insideFile, link);
        const viaLink = await resolveExternalFilePath(link, { vaultBase: vault });
        expect(viaLink.path).toBe('');
        expect(viaLink.error).toContain('Vault');
    });

    it('Vault 外路径允许，且 /vault 与 /vault-other 不发生前缀碰撞', async () => {
        const { root, vault } = tempDirs();
        const outsideFile = join(root, 'token-outside.json');
        writeFileSync(outsideFile, 'secret');
        const ok = await resolveExternalFilePath(outsideFile, { vaultBase: vault });
        expect(ok.error).toBe('');
        expect(ok.path.endsWith('token-outside.json')).toBe(true);

        const sibling = join(`${vault}-other`, 'token.json');
        mkdirSync(`${vault}-other`, { recursive: true });
        writeFileSync(sibling, 'secret');
        expect((await resolveExternalFilePath(sibling, { vaultBase: vault })).error).toBe('');
        expect(isPathInside(sibling, vault)).toBe(false);
        expect(isPathInside(join(vault, 'x'), vault)).toBe(true);
    });
});

describe('X-Sync-Token 只发往 https / 本机回环', () => {
    it('协议判定与 /\\host 拦截', () => {
        expect(isSecureTokenEndpoint('https://1900.live/photos-api')).toBe(true);
        expect(isSecureTokenEndpoint('http://localhost:8787')).toBe(true);
        expect(isSecureTokenEndpoint('http://127.0.0.1:8787')).toBe(true);
        expect(isSecureTokenEndpoint('http://[::1]:8787')).toBe(true);
        expect(isSecureTokenEndpoint('http://1900.live/photos-api')).toBe(false);
        expect(isSecureTokenEndpoint('not-a-url')).toBe(false);
        expect(sanitizeSafeUrl('/\\evil.example')).toBe('');
        expect(sanitizeSafeUrl('/photos/?album=jieqi')).toBe('/photos/?album=jieqi');
    });

    it('非 https 清单地址不带令牌，并给出提示', async () => {
        const cache = new MemoryTextCache();
        const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
        const http: HttpGet = async (url, _timeout, headers) => {
            calls.push({ url, headers });
            if (url.endsWith('/public-manifest')) return { status: 200, text: JSON.stringify(manifest) };
            return { status: 200, text: JSON.stringify({ ratings: {} }) };
        };
        const token = ['unit', 'token'].join('-');
        const data = await loadPhotoData({
            photoApiBase: 'http://1900.live/photos-api',
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http,
            syncToken: token
        });
        const primary = calls.find((call) => call.url.endsWith('/public-manifest'));
        expect(primary?.headers).toBeUndefined();
        expect(calls.some((call) => call.headers && call.headers['X-Sync-Token'] === token)).toBe(false);
        expect(data.warning).toContain('https');
    });

    it('https 清单地址仍携带令牌', async () => {
        const cache = new MemoryTextCache();
        const seen: Array<Record<string, string> | undefined> = [];
        const http: HttpGet = async (url, _timeout, headers) => {
            seen.push(headers);
            if (url.endsWith('/public-manifest')) return { status: 200, text: JSON.stringify(manifest) };
            return { status: 200, text: JSON.stringify({ ratings: {} }) };
        };
        const token = ['unit', 'token'].join('-');
        await loadPhotoData({
            photoApiBase: 'https://1900.live/photos-api',
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http,
            syncToken: token
        });
        expect(seen[0]).toEqual({ 'X-Sync-Token': token });
    });
});

describe('可见性 fail-closed', () => {
    it('卡片缺 visibility 一律拒绝；PUBLIC 放行', () => {
        expect(isPublicPickerCard({ kind: 'post', id: 'x' })).toBe(false);
        expect(isPublicPickerCard({ kind: 'post', id: 'x', visibility: 'PUBLIC' })).toBe(true);
        expect(normalizeCardsIndex({ items: { post: [{ kind: 'post', id: 'novis', title: '缺字段' }] } }).items).toHaveLength(0);
    });

    it('照片缺 visibility 拒绝；相册缺 visibility 仍放行', () => {
        const normalized = normalizePhotoManifest({
            albums: [{ id: 'a1', slug: 'jieqi', title: '节气' }],
            photos: [
                { id: 'p-no-vis', albumIds: ['a1'], albumSlugs: ['jieqi'], thumbUrl: 'https://photos.996288.xyz/t.webp' },
                { id: 'p-public', albumIds: ['a1'], albumSlugs: ['jieqi'], visibility: 'public', thumbUrl: 'https://photos.996288.xyz/t.webp' },
                { id: 'p-private', albumIds: ['a1'], albumSlugs: ['jieqi'], visibility: 'private', thumbUrl: 'https://photos.996288.xyz/t.webp' }
            ]
        });
        expect(normalized.photos.map((photo) => photo.id)).toEqual(['p-public']);
        expect(normalized.albums.map((album) => album.slug)).toEqual(['jieqi']);
        expect(normalized.albums[0].visibility).toBe('public');
    });
});

describe('回落提示按错误类型区分', () => {
    it('主清单 5xx / 网络失败时不误报“需只读令牌”', async () => {
        const cache = new MemoryTextCache();
        const http: HttpGet = async (url) => {
            if (url.endsWith('/public-manifest')) return { status: 503, text: 'down' };
            if (url === FALLBACK) return { status: 200, text: JSON.stringify(manifest) };
            return { status: 200, text: JSON.stringify({ ratings: {} }) };
        };
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            manifestFallbackUrl: FALLBACK,
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http
        });
        expect(data.usedFallback).toBe(true);
        expect(data.warning).toContain('暂不可用');
        expect(data.warning).not.toContain('需只读令牌');
    });

    it('主清单 401 时提示令牌原因', async () => {
        const cache = new MemoryTextCache();
        const http: HttpGet = async (url) => {
            if (url.endsWith('/public-manifest')) return { status: 401, text: 'unauthorized' };
            if (url === FALLBACK) return { status: 200, text: JSON.stringify(manifest) };
            return { status: 200, text: JSON.stringify({ ratings: {} }) };
        };
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            manifestFallbackUrl: FALLBACK,
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http
        });
        expect(data.warning).toContain('401');
        expect(data.warning).toContain('公开快照');
    });
});
