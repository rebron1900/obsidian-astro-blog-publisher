/**
 * 照片 / 相册选择器纯逻辑（0.1.7）：
 * - 前端分页与 `limit` 解耦（截断 bug 修复）；
 * - 模式合并：相册模式 = 动态相册 / 已选锁定；照片模式 = 单图 / Gallery；
 * - 底栏永远只有「清空已选」+ 1 个动态主按钮，文案与可用性可单测；
 * - Gallery 编辑态按 URL 反查公开照片，供原块预勾选。
 */
import { sanitizeSafeUrl } from '../security';
import { serializeGallery, serializePhotos, wrapItalicCaption } from '../shortcodes';
import type { GalleryImage } from '../shortcodes';
import type { PhotoAlbum, PhotoFilters, PhotoItem, PhotosBlockParams } from '../types';

export const PHOTOS_PAGE_SIZE = 24;
export type PickerMode = 'album' | 'photo';
export type PhotoSortOrder = 'newest' | 'oldest';

export interface PagedItems<T> {
    page: number;
    pages: number;
    total: number;
    items: T[];
    start: number;
    end: number;
}

/** 按全部匹配结果分页（page 从 1 开始，越界自动收敛到最近合法页）。 */
export function paginateItems<T>(items: T[], page: number, pageSize = PHOTOS_PAGE_SIZE): PagedItems<T> {
    const size = Math.max(1, Math.floor(Number(pageSize) || PHOTOS_PAGE_SIZE));
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / size));
    const requested = Math.floor(Number(page) || 1);
    const current = Math.min(Math.max(1, requested), pages);
    const start = (current - 1) * size;
    const end = Math.min(total, start + size);
    return { page: current, pages, total, items: items.slice(start, end), start, end };
}

export function paramsFromPicker(filters: PhotoFilters, limit: number, sortOrder: PhotoSortOrder): PhotosBlockParams {
    const params: PhotosBlockParams = { limit };
    for (const key of ['search', 'album', 'year', 'camera', 'lens', 'focal', 'rating'] as const) {
        const value = String(filters[key] ?? '').trim();
        if (value) params[key] = value;
    }
    if (filters.tags.length) {
        params.tags = [...filters.tags];
        params.tagMode = filters.tagMode;
    }
    if (sortOrder === 'oldest') params.sort = 'oldest';
    return params;
}

export interface PickerStateSummary {
    mode: PickerMode;
    selectedCount: number;
    edit: boolean;
    matchedCount: number;
    page: number;
    pages: number;
    ratingsAvailable: boolean;
}

export interface PickerAction {
    /** 主按钮文案：随模式 + 已选数 + 编辑态变化 */
    label: string;
    disabled: boolean;
    /** 底栏状态文案：匹配 X 张 · 第 p/P 页 · 已选 N 张 */
    info: string;
}

export function describePhotosPicker(state: PickerStateSummary): PickerAction {
    let label: string;
    let disabled = false;
    if (state.mode === 'album') {
        if (state.selectedCount > 0) {
            label = `${state.edit ? '更新' : '插入'}已选照片 (${state.selectedCount})`;
        } else {
            label = state.edit ? '更新动态相册' : '插入动态相册';
        }
    } else if (state.selectedCount === 0) {
        label = '请先选择照片';
        disabled = true;
    } else if (state.selectedCount === 1) {
        label = state.edit ? '更新为单张照片' : '插入单张照片';
    } else {
        label = `${state.edit ? '更新' : '插入'} Gallery (${state.selectedCount} 张)`;
    }

    const pages = Math.max(1, state.pages);
    const page = Math.min(Math.max(1, state.page), pages);
    let info = `匹配 ${state.matchedCount} 张 · 第 ${page}/${pages} 页 · 已选 ${state.selectedCount} 张`;
    if (!state.ratingsAvailable) info += ' · 评分暂不可用';
    return { label, disabled, info };
}

/** 按已选 Set 的插入顺序返回仍然公开的照片（已取消/私密 id 自动忽略）。 */
export function orderedSelectedPhotos(allPhotos: PhotoItem[], selectedIds: Iterable<string>): PhotoItem[] {
    const byId = new Map(allPhotos.map((photo) => [photo.id, photo]));
    const seen = new Set<string>();
    const out: PhotoItem[] = [];
    for (const raw of selectedIds) {
        const id = String(raw ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const photo = byId.get(id);
        if (photo) out.push(photo);
    }
    return out;
}

export function escapeMarkdownAlt(raw: string): string {
    return String(raw ?? '')
        .replace(/\r?\n/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\[/g, '\\[')
        .replace(/\]/g, '\\]')
        .trim();
}

/** 单张照片输出 Markdown 图片：alt 取自 title/caption，URL 必须经安全校验。 */
export function buildSingleImageMarkdown(photo: Pick<PhotoItem, 'originalUrl' | 'title' | 'caption'> & { thumbUrl?: string }): string {
    const url = sanitizeSafeUrl(photo.originalUrl || photo.thumbUrl || '');
    if (!url) throw new Error('照片图片地址不安全');
    const alt = escapeMarkdownAlt(photo.title || photo.caption || '');
    const target = /[\s()<>]/.test(url) ? `<${url.replace(/>/g, '%3E')}>` : url;
    return `![${alt}](${target})`;
}

export interface PickerOutputInput {
    mode: PickerMode;
    filters: PhotoFilters;
    limit: number;
    sortOrder: PhotoSortOrder;
    allPhotos: PhotoItem[];
    selectedIds: Iterable<string>;
    /** 相册介绍（可选）：动态/锁定写 caption 参数；Gallery / 单图写围栏后 *介绍* 行 */
    caption?: string;
}

/** 主按钮唯一输出：相册模式（动态 / 锁定）与照片模式（单图 / Gallery）。 */
export function buildPhotosPickerOutput(input: PickerOutputInput): string {
    const selected = orderedSelectedPhotos(input.allPhotos, input.selectedIds);
    const caption = String(input.caption ?? '').replace(/\s+/g, ' ').trim();
    if (input.mode === 'album') {
        if (selected.length) return serializePhotos(caption ? { caption } : {}, selected.map((photo) => photo.id));
        return serializePhotos({ ...paramsFromPicker(input.filters, input.limit, input.sortOrder), ...(caption ? { caption } : {}) });
    }
    if (!selected.length) throw new Error('请先选择照片');
    if (selected.length === 1) {
        const single = buildSingleImageMarkdown(selected[0]);
        const italic = wrapItalicCaption(caption);
        return italic ? `${single}\n\n${italic}` : single;
    }
    return serializeGallery(
        selected.map((photo) => ({
            src: photo.originalUrl || photo.thumbUrl,
            alt: photo.title || photo.caption || ''
        })),
        caption
    );
}

/** 「填入相册简介」目标相册：优先当前筛选选中的相册 slug，其次已勾选照片里最集中的相册。 */
export function resolveAlbumForDescription(
    albums: PhotoAlbum[],
    filters: PhotoFilters,
    selectedPhotos: PhotoItem[]
): PhotoAlbum | null {
    const wantedSlug = String(filters.album || '').trim();
    if (wantedSlug) {
        return albums.find((album) => album.slug === wantedSlug || album.title === wantedSlug) || null;
    }
    const tally = new Map<string, number>();
    for (const photo of selectedPhotos) {
        const keys = photo.albumSlugs?.length ? photo.albumSlugs : photo.albumIds || [];
        for (const key of keys) tally.set(key, (tally.get(key) || 0) + 1);
    }
    let bestKey = '';
    let bestCount = 0;
    for (const [key, count] of tally) {
        if (count > bestCount) {
            bestCount = count;
            bestKey = key;
        }
    }
    if (!bestKey) return null;
    return albums.find((album) => album.slug === bestKey || album.id === bestKey) || null;
}

/** 编辑现成 gallery 块：按 originalUrl / thumbUrl 匹配公开照片，统计未匹配的外链图。 */
export function matchGallerySelection(
    photos: PhotoItem[],
    images: GalleryImage[]
): { ids: string[]; unmatched: number } {
    const byUrl = new Map<string, string>();
    for (const photo of photos) {
        for (const url of [photo.originalUrl, photo.thumbUrl]) {
            const safe = sanitizeSafeUrl(url);
            if (safe) byUrl.set(safe, photo.id);
        }
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    let unmatched = 0;
    for (const image of images) {
        const safe = sanitizeSafeUrl(image.src);
        const id = safe ? byUrl.get(safe) : undefined;
        if (!id) {
            unmatched += 1;
            continue;
        }
        if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
        }
    }
    return { ids, unmatched };
}
