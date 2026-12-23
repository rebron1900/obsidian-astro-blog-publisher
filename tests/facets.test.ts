import { describe, expect, it } from 'vitest';
import { linkedPhotoFacets, withoutDimension } from '../src/facets';
import type { PhotoAlbum, PhotoFilters, PhotoItem, PhotoRatings } from '../src/types';
import { defaultPhotoFilters } from '../src/photos';

function photo(partial: Partial<PhotoItem> & { id: string }): PhotoItem {
    return {
        albumIds: [],
        albumSlugs: [],
        tags: [],
        originalUrl: `https://cdn.test/${partial.id}.jpg`,
        thumbUrl: `https://cdn.test/${partial.id}_t.jpg`,
        visibility: 'public',
        ...partial
    };
}

const PHOTOS: PhotoItem[] = [
    photo({ id: 'a', year: undefined, albumSlugs: ['trips'], dateTaken: '2025-05-01', exif: { make: 'Canon', model: 'R5', lens: 'RF 24-70' }, tags: ['山', '徒步'] }),
    photo({ id: 'b', albumSlugs: ['trips', 'city'], dateTaken: '2024-06-01', exif: { make: 'Canon', model: 'R5', lens: 'RF 85' }, tags: ['城市'] }),
    photo({ id: 'c', albumSlugs: ['city'], dateTaken: '2024-01-01', exif: { make: 'Sony', model: 'A7C', lens: 'FE 35' }, tags: ['城市', '夜'] }),
    photo({ id: 'd', albumSlugs: ['misc'], dateTaken: '2023-12-31', exif: { make: 'Sony', model: 'A7C', lens: 'FE 35' }, tags: [] })
];

const ALBUMS: PhotoAlbum[] = [
    { id: '1', slug: 'trips', title: '旅行' },
    { id: '2', slug: 'city', title: '城市' },
    { id: '3', slug: 'misc', title: '杂项' }
];

const filtersOf = (overrides: Partial<PhotoFilters> = {}): PhotoFilters => defaultPhotoFilters(overrides);

describe('linkedPhotoFacets：留一法联动', () => {
    it('无筛选时给出全量选项与数量', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf(), {}, ALBUMS);
        expect(facets.years.map((y) => `${y.value}:${y.count}`)).toEqual(['2025:1', '2024:2', '2023:1']);
        expect(facets.albums.map((a) => a.label)).toEqual(['城市', '旅行', '杂项']);
        expect(facets.cameras.map((c) => `${c.value}:${c.count}`)).toEqual(['Canon R5:2', 'Sony A7C:2']);
        expect(facets.tags.map((t) => `${t.tag}:${t.count}`)).toEqual(['城市:2', '山:1', '徒步:1', '夜:1']);
    });

    it('选了相机后，年份只出现该相机拍过的年份', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf({ camera: 'Canon R5' }), {}, ALBUMS);
        expect(facets.years.map((y) => y.value)).toEqual(['2025', '2024']);
        expect(facets.tags.map((t) => t.tag).sort((a, b) => a.localeCompare(b, 'zh-CN'))).toEqual(['城市', '山', '徒步']);
    });

    it('选了标签后，相册只剩含该标签的照片所在相册', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf({ tags: ['城市'] }), {}, ALBUMS);
        expect(facets.albums.map((a) => `${a.label}:${a.count}`)).toEqual(['城市:2', '旅行:1']);
    });

    it('相册计数按「照片出现在相册」去重计一次', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf(), {}, ALBUMS);
        const trips = facets.albums.find((a) => a.value === 'trips');
        expect(trips?.count).toBe(2);
    });

    it('已选中的 0 命中选项保留在列表里（count 0，可取消）', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf({ year: '2019' }), {}, ALBUMS);
        const kept = facets.years.find((y) => y.value === '2019');
        expect(kept).toEqual({ value: '2019', label: '2019', count: 0 });
    });

    it('已选标签 0 命中时保留且置底', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf({ camera: 'Canon R5', tags: ['山', '海边'] }), {}, ALBUMS);
        const kept = facets.tags.find((t) => t.tag === '海边');
        expect(kept?.count).toBe(0);
    });

    it('评分维度按档位计数，且不受自身筛选影响', () => {
        const ratings: PhotoRatings = { a: { sum: 10, count: 2, avg: 5 }, b: { sum: 8, count: 2, avg: 4 } };
        const facets = linkedPhotoFacets(PHOTOS, filtersOf({ rating: '5' }), ratings, ALBUMS);
        const five = facets.ratings.find((r) => r.value === '5');
        expect(five?.count).toBe(1);
    });

    it('withoutDimension 只清空对应维度', () => {
        const filters = filtersOf({ camera: 'Canon R5', year: '2024', tags: ['山'], search: 'x' });
        const noCamera = withoutDimension(filters, 'camera');
        expect(noCamera.camera).toBe('');
        expect(noCamera.year).toBe('2024');
        expect(noCamera.tags).toEqual(['山']);
        expect(noCamera.search).toBe('x');
        const noTags = withoutDimension(filters, 'tags');
        expect(noTags.tags).toEqual([]);
        expect(noTags.camera).toBe('Canon R5');
    });

    it('相册用可读标题作 label', () => {
        const facets = linkedPhotoFacets(PHOTOS, filtersOf(), {}, ALBUMS);
        const trips = facets.albums.find((a) => a.value === 'trips');
        expect(trips?.label).toBe('旅行');
        const unknown = linkedPhotoFacets(PHOTOS, filtersOf({ album: 'ghost-album' }), {}, ALBUMS).albums.find((a) => a.value === 'ghost-album');
        expect(unknown?.label).toBe('ghost-album');
    });
});
