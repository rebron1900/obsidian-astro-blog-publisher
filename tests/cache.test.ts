import { describe, expect, it } from 'vitest';
import { MemoryTextCache, parseCachedJson } from '../src/cache';
import { loadJsonWithFallback, type HttpGet } from '../src/data-source';
import { loadPhotoData } from '../src/photo-source';

const okHttp = (text: string, status = 200): HttpGet => async () => ({ status, text });

describe('离线缓存与失败降级', () => {
    it('photo-api 只读清单令牌只放进 X-Sync-Token 请求头', async () => {
        const cache = new MemoryTextCache();
        const calls: Array<Record<string, string> | undefined> = [];
        const http: HttpGet = async (url, _timeout, headers) => {
            calls.push(headers);
            if (url.endsWith('/public-manifest')) return { status: 200, text: JSON.stringify({ albums: [], photos: [] }) };
            return { status: 200, text: JSON.stringify({ ok: true, ratings: {} }) };
        };
        const token = ['unit', 'test', 'token'].join('-');
        await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            cache,
            manifestCachePath: 'm.json',
            ratingsCachePath: 'r.json',
            http,
            syncToken: token
        });
        expect(calls[0]).toEqual({ 'X-Sync-Token': token });
        expect(calls[1]).toBeUndefined();
    });

    it('photo-api 评分失败时保留相册清单并降级为无评分', async () => {
        const cache = new MemoryTextCache();
        const manifest = { albums: [{ id: 'a1', slug: 'jieqi', title: '节气' }], photos: [{ id: 'ph1', albumIds: ['a1'], albumSlugs: ['jieqi'], width: 1, height: 1, thumbUrl: 'https://photos.996288.xyz/t.webp', originalUrl: 'https://photos.996288.xyz/o.jpg', visibility: 'public' }] };
        const http: HttpGet = async (url) => {
            if (url.endsWith('/public-manifest')) return { status: 200, text: JSON.stringify(manifest) };
            throw new Error('ratings down');
        };
        const data = await loadPhotoData({ photoApiBase: 'https://example.com/photos-api', cache, manifestCachePath: 'm.json', ratingsCachePath: 'r.json', http });
        expect(data.manifest.photos).toHaveLength(1);
        expect(data.ratingsAvailable).toBe(false);
        expect(data.warning).toContain('评分不可用');
    });

    it('远程成功写入缓存；远程失败读旧缓存并标记 stale', async () => {
        const cache = new MemoryTextCache();
        const first = await loadJsonWithFallback({
            url: 'https://example.com/index.json',
            cache,
            cachePath: 'cache/index.json',
            http: okHttp(JSON.stringify({ value: 1 })),
            local: async () => null,
            parse: (raw) => raw as { value: number }
        });
        expect(first).toMatchObject({ source: 'remote', stale: false, data: { value: 1 } });
        const cached = await cache.read('cache/index.json');
        expect(JSON.parse(cached!)).toEqual({ value: 1 });

        const second = await loadJsonWithFallback({
            url: 'https://example.com/index.json',
            cache,
            cachePath: 'cache/index.json',
            http: async () => {
                throw new Error('offline');
            },
            local: async () => null,
            parse: (raw) => raw as { value: number }
        });
        expect(second).toMatchObject({ source: 'cache', stale: true, data: { value: 1 } });
        expect(second.error).toContain('远程拉取失败');
    });

    it('本机文件优先于远程；本机坏文件时回落到远程', async () => {
        const cache = new MemoryTextCache();
        const localFirst = await loadJsonWithFallback({
            url: 'https://example.com/index.json',
            localPath: '/tmp/local.json',
            cache,
            cachePath: 'cache/index.json',
            http: okHttp(JSON.stringify({ value: 'remote' })),
            local: async () => JSON.stringify({ value: 'local' }),
            parse: (raw) => raw as { value: string }
        });
        expect(localFirst).toMatchObject({ source: 'local', data: { value: 'local' } });

        const fallback = await loadJsonWithFallback({
            url: 'https://example.com/index.json',
            localPath: '/tmp/bad.json',
            cache,
            cachePath: 'cache/index.json',
            http: okHttp(JSON.stringify({ value: 'remote' })),
            local: async () => '{bad json',
            parse: (raw) => raw as { value: string }
        });
        expect(fallback).toMatchObject({ source: 'remote', data: { value: 'remote' } });
    });

    it('全部失败且无缓存时返回 none，不抛错；坏缓存忽略', async () => {
        const cache = new MemoryTextCache({ 'cache/index.json': '{broken' });
        const result = await loadJsonWithFallback({
            url: 'https://example.com/index.json',
            cache,
            cachePath: 'cache/index.json',
            http: async () => ({ status: 500, text: 'down' }),
            local: async () => null,
            parse: (raw) => raw
        });
        expect(result.data).toBeNull();
        expect(result.source).toBe('none');
        expect(parseCachedJson('{broken')).toBeNull();
    });
});
