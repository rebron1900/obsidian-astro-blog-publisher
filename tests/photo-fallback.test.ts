import { describe, expect, it } from 'vitest';
import { MemoryTextCache } from '../src/cache';
import type { HttpGet } from '../src/data-source';
import { loadPhotoData, sourceLabel } from '../src/photo-source';

const FALLBACK = 'https://raw.githubusercontent.com/example/astro-book/main/src/data/photos.json';

const snapshot = {
    rev: 1016,
    generatedAt: '2026-12-20T10:30:44.827Z',
    albums: [{ id: 'a1', slug: 'jieqi', title: '节气', coverUrl: 'https://photos.996288.xyz/a/cover.webp' }],
    photos: [
        {
            id: 'ph1',
            albumIds: ['a1'],
            albumSlugs: ['jieqi'],
            width: 1,
            height: 1,
            visibility: 'public',
            thumbUrl: 'https://photos.996288.xyz/p/thumb.webp',
            originalUrl: 'https://photos.996288.xyz/p/orig.jpg',
            gps: { lat: 1, lng: 2 },
            hue: 12
        }
    ]
};

const ratings = { rev: 3, ratings: { ph1: { sum: 9, count: 2, avg: 4.5 } } };

describe('照片清单两级数据源：实时清单 → 免令牌公开快照', () => {
    it('主清单 401 时自动改用公开快照，且快照请求不带令牌', async () => {
        const cache = new MemoryTextCache();
        const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
        const http: HttpGet = async (url, _timeout, headers) => {
            calls.push({ url, headers });
            if (url.endsWith('/public-manifest')) return { status: 401, text: 'unauthorized' };
            if (url === FALLBACK) return { status: 200, text: JSON.stringify(snapshot) };
            return { status: 200, text: JSON.stringify(ratings) };
        };
        const token = ['unit', 'token'].join('-');
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            manifestFallbackUrl: FALLBACK,
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http,
            syncToken: token
        });

        expect(data.usedFallback).toBe(true);
        expect(data.source).toBe('remote-fallback');
        expect(data.manifest.photos.map((photo) => photo.id)).toEqual(['ph1']);
        expect(data.manifest.albums[0]).toMatchObject({ slug: 'jieqi', visibility: 'public' });
        expect(data.warning).toContain('公开快照');
        expect(data.ratingsAvailable).toBe(true);
        expect(data.ratings.ph1).toMatchObject({ avg: 4.5, count: 2 });

        const fallbackCall = calls.find((call) => call.url === FALLBACK);
        expect(fallbackCall?.headers).toBeUndefined();
        expect(calls[0]).toMatchObject({ url: 'https://example.com/photos-api/public-manifest', headers: { 'X-Sync-Token': token } });
    });

    it('主清单可用时不请求公开快照，也不提示降级', async () => {
        const cache = new MemoryTextCache();
        const urls: string[] = [];
        const http: HttpGet = async (url) => {
            urls.push(url);
            if (url.endsWith('/public-manifest')) return { status: 200, text: JSON.stringify(snapshot) };
            return { status: 200, text: JSON.stringify(ratings) };
        };
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            manifestFallbackUrl: FALLBACK,
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http,
            syncToken: 'unit-token'
        });
        expect(urls).not.toContain(FALLBACK);
        expect(data).toMatchObject({ source: 'remote', usedFallback: false });
        expect(data.warning).toBeUndefined();
    });

    it('主清单与快照都失败时使用旧缓存，并提示快照不可用', async () => {
        const cache = new MemoryTextCache({ 'photo-manifest.json': JSON.stringify(snapshot) });
        const http: HttpGet = async (url) => {
            if (url.endsWith('/public-manifest')) return { status: 401, text: 'unauthorized' };
            if (url === FALLBACK) throw new Error('octet-stream down');
            return { status: 500, text: 'ratings down' };
        };
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            manifestFallbackUrl: FALLBACK,
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http
        });
        expect(data.usedFallback).toBe(false);
        expect(data.source).toBe('cache');
        expect(data.stale).toBe(true);
        expect(data.manifest.photos).toHaveLength(1);
        expect(data.warning).toContain('公开快照不可用');
        expect(data.warning).toContain('评分不可用');
    });

    it('未配置快照地址时保持原行为：401 只给出令牌说明', async () => {
        const cache = new MemoryTextCache();
        const http: HttpGet = async (url) => {
            if (url.endsWith('/public-manifest')) return { status: 401, text: 'unauthorized' };
            return { status: 200, text: JSON.stringify(ratings) };
        };
        const data = await loadPhotoData({
            photoApiBase: 'https://example.com/photos-api',
            cache,
            manifestCachePath: 'photo-manifest.json',
            ratingsCachePath: 'photo-ratings.json',
            http
        });
        expect(data.usedFallback).toBe(false);
        expect(data.manifest.photos).toHaveLength(0);
        expect(data.warning).toContain('401');
        expect(data.warning).toContain('PHOTOS_SYNC_TOKEN');
    });

    it('来源提示只显示主机与路径，不泄露查询串或令牌', () => {
        expect(sourceLabel('https://raw.githubusercontent.com/o/r/main/src/data/photos.json')).toBe(
            'raw.githubusercontent.com/o/r/main/src/data/photos.json'
        );
        expect(sourceLabel('https://example.com/x.json?token=abc')).toBe('example.com/x.json');
        expect(sourceLabel('')).toBe('');
    });
});
