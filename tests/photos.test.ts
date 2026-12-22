import { describe, expect, it } from 'vitest';
import {
    defaultPhotoFilters,
    filterPhotos,
    filtersFromParams,
    focalBucket,
    matchesPhotoFilters,
    normalizePhotoManifest,
    normalizeRatings,
    photoFacets,
    ratingBucketOf,
    resolvePhotos,
    sortPhotos,
    yearOf
} from '../src/photos';
import { serializePhotos } from '../src/shortcodes';
import type { PhotoItem } from '../src/types';

const photos: PhotoItem[] = [
    {
        id: 'ph1',
        albumIds: ['a1'],
        albumSlugs: ['jieqi'],
        title: '雪山',
        caption: '清晨日照金山',
        city: '康定',
        width: 4000,
        height: 3000,
        dateTaken: '2025-01-05T08:00:00.000Z',
        exif: { make: 'SONY', model: 'ILCE-7M4', lens: 'FE 24-70mm F2.8 GM II', focalLength: '24mm' },
        tags: ['自然风光', '雪山'],
        originalUrl: 'https://photos.996288.xyz/1/orig.jpg',
        thumbUrl: 'https://photos.996288.xyz/1/thumb.webp',
        visibility: 'public'
    },
    {
        id: 'ph2',
        albumIds: [],
        albumSlugs: [],
        title: '城市夜景',
        caption: '霓虹灯',
        city: '重庆',
        width: 3000,
        height: 4000,
        dateTaken: '2024-06-01T20:00:00.000Z',
        exif: { make: 'Apple', model: 'iPhone 16 Pro' },
        tags: ['城市'],
        originalUrl: 'https://photos.996288.xyz/2/orig.jpg',
        thumbUrl: 'https://photos.996288.xyz/2/thumb.webp',
        visibility: 'public'
    }
];

describe('photo-api 公开清单归一化', () => {
    it('丢弃非 public 照片与相册，保留公开字段', () => {
        const manifest = normalizePhotoManifest({
            albums: [
                { id: 'a1', slug: 'jieqi', title: '节气', visibility: 'public' },
                { id: 'a2', slug: 'private', title: '私密', visibility: 'private' }
            ],
            photos: [...photos, { ...photos[0], id: 'ph_private', visibility: 'private' }]
        });
        expect(manifest.albums.map((album) => album.slug)).toEqual(['jieqi']);
        expect(manifest.photos.map((photo) => photo.id)).toEqual(['ph1', 'ph2']);
    });

    it('评分归一化：count/avg 非正数丢弃，sum 缺省补齐', () => {
        const ratings = normalizeRatings({ ratings: { ph1: { count: 2, avg: 4.5 }, bad: { count: 0, avg: 5 }, noavg: { count: 1, avg: 0 } } });
        expect(ratings.ph1).toEqual({ count: 2, avg: 4.5, sum: 9 });
        expect(ratings.bad).toBeUndefined();
    });
});

describe('9 维照片筛选', () => {
    it('search 覆盖标题/描述/城市/相机/镜头/相册/标签', () => {
        for (const query of ['雪山', '金山', '康定', 'ILCE', '24-70', 'jieqi', '自然风光']) {
            expect(filterPhotos(photos, defaultPhotoFilters({ search: query }))).toHaveLength(1);
        }
    });

    it('album / year / camera / lens / focal', () => {
        expect(filterPhotos(photos, defaultPhotoFilters({ album: 'jieqi' })).map((p) => p.id)).toEqual(['ph1']);
        expect(filterPhotos(photos, defaultPhotoFilters({ year: '2024' })).map((p) => p.id)).toEqual(['ph2']);
        expect(filterPhotos(photos, defaultPhotoFilters({ camera: 'SONY ILCE-7M4' })).map((p) => p.id)).toEqual(['ph1']);
        expect(filterPhotos(photos, defaultPhotoFilters({ lens: 'FE 24-70mm F2.8 GM II' })).map((p) => p.id)).toEqual(['ph1']);
        expect(focalBucket(photos[0])).toBe('24–35mm');
        expect(filterPhotos(photos, defaultPhotoFilters({ focal: '24–35mm' })).map((p) => p.id)).toEqual(['ph1']);
        expect(yearOf(photos[1])).toBe('2024');
    });

    it('tags OR/AND 与 rating 分档（含未评分）', () => {
        expect(filterPhotos(photos, defaultPhotoFilters({ tags: ['雪山', '城市'], tagMode: 'or' }))).toHaveLength(2);
        expect(filterPhotos(photos, defaultPhotoFilters({ tags: ['雪山', '城市'], tagMode: 'and' }))).toHaveLength(0);
        const ratings = { ph1: { sum: 10, count: 2, avg: 5 } };
        expect(filterPhotos(photos, defaultPhotoFilters({ rating: '5' }), ratings).map((p) => p.id)).toEqual(['ph1']);
        expect(filterPhotos(photos, defaultPhotoFilters({ rating: '0' }), ratings).map((p) => p.id)).toEqual(['ph2']);
        expect(ratingBucketOf(ratings.ph1)).toBe(5);
    });

    it('sort newest/oldest 与锁定 ids（仅公开）', () => {
        expect(sortPhotos(photos, 'newest')[0].id).toBe('ph1');
        expect(sortPhotos(photos, 'oldest')[0].id).toBe('ph2');
        const locked = resolvePhotos(
            { manifest: { albums: [], photos }, ratings: {}, ratingsAvailable: false },
            { ids: ['ph2', 'ph_missing', 'ph1'] }
        );
        expect(locked.locked).toBe(true);
        expect(locked.photos.map((p) => p.id)).toEqual(['ph2', 'ph1']);
    });

    it('facets 与筛选摘要类型正确', () => {
        const facets = photoFacets(photos);
        expect(facets.years).toEqual(['2025', '2024']);
        expect(facets.cameras).toContain('SONY ILCE-7M4');
        expect(facets.tags.some((tag) => tag.tag === '雪山')).toBe(true);
        expect(filtersFromParams({ album: 'jieqi', tags: ['雪山'], tagMode: 'and' }).tagMode).toBe('and');
    });
});

describe('photos 块序列化与锁定', () => {
    it('筛选输出包含 9 维参数；锁定输出只有 ids', () => {
        const dynamic = serializePhotos({ album: 'jieqi', tags: ['雪山'], tagMode: 'and', sort: 'oldest', limit: 5 });
        expect(dynamic).toContain('album: "jieqi"');
        expect(dynamic).toContain('tags: ["雪山"]');
        expect(dynamic).toContain('sort: "oldest"');
        expect(dynamic).toContain('limit: 5');
        const locked = serializePhotos({}, ['ph1', 'ph2']);
        expect(locked).toContain('ids: ["ph1", "ph2"]');
        expect(locked).not.toContain('album');
    });
});
