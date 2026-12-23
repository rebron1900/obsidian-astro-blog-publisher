/**
 * 留一法（leave-one-out）交叉联动筛选。
 *
 * 每个筛选维度的可用选项与数量，用「把这一维清空、其余条件全部保留」的照片集合来算：
 * 于是选了相机 5D4 之后，年份只剩拍过的年份、标签只剩那批照片的标签，而不会把全库 120 个标签
 * 一股脑铺出来。标签维度同理（清空已选标签，再统计其它条件命中的照片的标签）。
 */
import {
    cameraOf,
    focalBucket,
    lensOf,
    ratingBucketOf,
    matchesPhotoFilters,
    yearOf,
    defaultPhotoFilters,
    type PhotoFacets
} from './photos';
import type { PhotoAlbum, PhotoFilters, PhotoItem, PhotoRatings } from './types';

export interface CountedOption {
    value: string;
    label: string;
    count: number;
}

export interface LinkedPhotoFacets {
    albums: CountedOption[];
    years: CountedOption[];
    cameras: CountedOption[];
    lenses: CountedOption[];
    focals: CountedOption[];
    ratings: CountedOption[];
    tags: Array<{ tag: string; count: number }>;
}

type Dimension = 'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating' | 'tags';

/** 清空某一维后的筛选条件（搜索、其它维度都保留）。 */
export function withoutDimension(filters: PhotoFilters, dimension: Dimension): PhotoFilters {
    if (dimension === 'tags') return { ...filters, tags: [] };
    return { ...filters, [dimension]: '' };
}

function countValues(photos: PhotoItem[], extract: (photo: PhotoItem) => string | undefined | null): Map<string, number> {
    const counts = new Map<string, number>();
    for (const photo of photos) {
        const value = String(extract(photo) ?? '').trim();
        if (!value) continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return counts;
}

function sortByCountDesc(counts: Map<string, number>): CountedOption[] {
    return [...counts.entries()]
        .map(([value, count]) => ({ value, label: value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'zh-CN'));
}

function finish(counts: Map<string, number>, selected: string | null | undefined, labelOf?: (value: string) => string): CountedOption[] {
    const options = sortByCountDesc(counts).map((option) => (labelOf ? { ...option, label: labelOf(option.value) } : option));
    // 已选中的值永远保留（哪怕 0 命中），否则用户无法在变化后的列表里取消它
    if (selected && !counts.has(selected)) {
        options.unshift({ value: selected, label: labelOf ? labelOf(selected) : selected, count: 0 });
    }
    return options;
}

/** 年份按数值降序更好扫；已选的 0 命中值仍在最前。 */
function finishYears(counts: Map<string, number>, selected: string | null | undefined): CountedOption[] {
    const options = finish(counts, selected);
    const rest = options.filter((option) => !(option.value === selected && option.count === 0));
    rest.sort((a, b) => b.value.localeCompare(a.value));
    const kept = options.filter((option) => option.value === selected && option.count === 0);
    return [...kept, ...rest];
}

/**
 * 计算 7 个照片筛选维度的联动选项。
 * @param albums 相册清单（用于把 slug 换成可读标题；只影响 label）
 */
export function linkedPhotoFacets(
    photos: PhotoItem[],
    filters: PhotoFilters,
    ratings: PhotoRatings = {},
    albums: PhotoAlbum[] = []
): LinkedPhotoFacets {
    const base = { ...defaultPhotoFilters(), ...filters };
    const matching = (dimension: Dimension) => photos.filter((photo) => matchesPhotoFilters(photo, withoutDimension(base, dimension), ratings));
    const albumTitles = new Map(albums.map((album) => [album.slug, album.title || album.slug]));
    const albumLabel = (slug: string) => albumTitles.get(slug) ?? slug;

    // 一张照片可能在多个相册里，逐张按全部 slug 计数
    const albumHits = new Map<string, number>();
    for (const photo of matching('album')) {
        for (const slug of new Set(photo.albumSlugs || [])) {
            if (slug) albumHits.set(slug, (albumHits.get(slug) ?? 0) + 1);
        }
    }

    const yearCounts = countValues(matching('year'), yearOf);
    const cameraCounts = countValues(matching('camera'), cameraOf);
    const lensCounts = countValues(matching('lens'), lensOf);
    const focalCounts = countValues(matching('focal'), focalBucket);

    const ratingPhotos = matching('rating');
    const ratingCounts = new Map<string, number>();
    for (const photo of ratingPhotos) {
        const bucket = String(ratingBucketOf(ratings[photo.id]));
        ratingCounts.set(bucket, (ratingCounts.get(bucket) ?? 0) + 1);
    }
    const ratingLabels: Record<string, string> = { '5': '5 星', '4': '4 星', '3': '3 星', '2': '2 星', '1': '1 星', '0': '未评分' };
    const ratingOptions = ['5', '4', '3', '2', '1', '0']
        .filter((value) => (ratingCounts.get(value) ?? 0) > 0 || base.rating === value)
        .map((value) => ({ value, label: ratingLabels[value], count: ratingCounts.get(value) ?? 0 }));

    const tagHits = new Map<string, { tag: string; count: number }>();
    for (const photo of matching('tags')) {
        for (const tag of new Set(photo.tags || [])) {
            if (!tag) continue;
            const key = tag.toLowerCase();
            const entry = tagHits.get(key);
            if (entry) entry.count += 1;
            else tagHits.set(key, { tag, count: 1 });
        }
    }
    const tags = [...tagHits.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
    for (const selected of base.tags) {
        if (!tags.some((entry) => entry.tag.toLowerCase() === selected.toLowerCase())) tags.push({ tag: selected, count: 0 });
    }

    return {
        albums: finish(albumHits, base.album, albumLabel),
        years: finishYears(yearCounts, base.year),
        cameras: finish(cameraCounts, base.camera),
        lenses: finish(lensCounts, base.lens),
        focals: finish(focalCounts, base.focal),
        ratings: ratingOptions,
        tags
    };
}

/** 结果区用的总数（与筛选一致）。 */
export function countMatchingPhotos(photos: PhotoItem[], filters: PhotoFilters, ratings: PhotoRatings = {}): number {
    return photos.filter((photo) => matchesPhotoFilters(photo, filters, ratings)).length;
}

/** 旧的全量 facets（无筛选）仍保留给需要的调用方。 */
export type { PhotoFacets };
