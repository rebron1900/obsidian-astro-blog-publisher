/** photo-api 公开清单、9 维筛选与锁定选择（与一期 photos/filter.ts 口径一致）。 */
import { sanitizeSafeUrl } from './security';
import { summarizePhotoFilters } from './shortcodes';
import type { PhotoAlbum, PhotoData, PhotoFilters, PhotoItem, PhotoManifest, PhotoRating, PhotoRatings, PhotosBlockParams } from './types';

export function normalizeRatings(raw: unknown): PhotoRatings {
    const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).ratings ?? raw : {};
    const ratings: PhotoRatings = {};
    if (!source || typeof source !== 'object' || Array.isArray(source)) return ratings;
    for (const [id, entry] of Object.entries(source as Record<string, unknown>)) {
        if (!id || !entry || typeof entry !== 'object') continue;
        const value = entry as Record<string, unknown>;
        const count = Number(value.count);
        const avg = Number(value.avg);
        const sum = Number(value.sum);
        if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(avg) || avg <= 0) continue;
        ratings[id] = { sum: Number.isFinite(sum) && sum > 0 ? sum : avg * count, count: Math.floor(count), avg };
    }
    return ratings;
}

function asString(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
}

/** 只收公开照片与公开相册；非 public 一律丢弃（插件绝不展示私密照片）。 */
export function normalizePhotoManifest(raw: unknown): PhotoManifest {
    if (!raw || typeof raw !== 'object') return { albums: [], photos: [] };
    const record = raw as Record<string, unknown>;
    const albums: PhotoAlbum[] = [];
    for (const entry of Array.isArray(record.albums) ? record.albums : []) {
        if (!entry || typeof entry !== 'object') continue;
        const album = entry as Record<string, unknown>;
        if (asString(album.visibility) && asString(album.visibility).toLowerCase() !== 'public') continue;
        if (!asString(album.id) || !asString(album.slug)) continue;
        albums.push({
            id: asString(album.id),
            slug: asString(album.slug),
            title: asString(album.title) || asString(album.slug),
            description: asString(album.description) || undefined,
            coverUrl: sanitizeSafeUrl(album.coverUrl) || null,
            photoCount: Number(album.photoCount) || undefined,
            visibility: asString(album.visibility) || 'public'
        });
    }
    const photos: PhotoItem[] = [];
    for (const entry of Array.isArray(record.photos) ? record.photos : []) {
        if (!entry || typeof entry !== 'object') continue;
        const photo = entry as Record<string, unknown>;
        // 照片必须显式声明 public；缺失或其它值一律拒绝（fail-closed）。
        if (asString(photo.visibility).trim().toLowerCase() !== 'public') continue;
        const id = asString(photo.id);
        const thumbUrl = sanitizeSafeUrl(photo.thumbUrl);
        const originalUrl = sanitizeSafeUrl(photo.originalUrl);
        if (!id || !thumbUrl) continue;
        photos.push({
            id,
            albumIds: Array.isArray(photo.albumIds) ? photo.albumIds.map(asString).filter(Boolean) : [],
            albumSlugs: Array.isArray(photo.albumSlugs) ? photo.albumSlugs.map(asString).filter(Boolean) : [],
            title: asString(photo.title) || undefined,
            caption: asString(photo.caption) || undefined,
            width: Number(photo.width) || 0,
            height: Number(photo.height) || 0,
            dateTaken: photo.dateTaken ? asString(photo.dateTaken) : null,
            city: asString(photo.city) || undefined,
            exif: photo.exif && typeof photo.exif === 'object' ? (photo.exif as PhotoItem['exif']) : undefined,
            tags: Array.isArray(photo.tags) ? photo.tags.map(asString).filter(Boolean) : [],
            originalUrl: originalUrl || thumbUrl,
            thumbUrl,
            dominantColor: asString(photo.dominantColor) || undefined,
            visibility: 'public'
        });
    }
    return { rev: Number(record.rev) || undefined, generatedAt: asString(record.generatedAt) || undefined, albums, photos };
}

export function yearOf(photo: PhotoItem): string {
    return (/^(\d{4})/.exec(photo.dateTaken || '') || [])[1] || '';
}

export function cameraOf(photo: PhotoItem): string {
    const make = asString(photo.exif?.make).trim();
    const model = asString(photo.exif?.model).trim();
    if (make && model && !model.toLowerCase().startsWith(make.toLowerCase())) return `${make} ${model}`;
    return model || make;
}

export function lensOf(photo: PhotoItem): string {
    return asString(photo.exif?.lens).trim();
}

export function focalBucket(photo: PhotoItem): string {
    const match = /(\d+(?:\.\d+)?)/.exec(asString(photo.exif?.focalLength));
    if (!match) return '';
    const mm = Number(match[1]);
    if (!Number.isFinite(mm)) return '';
    if (mm < 24) return '<24mm';
    if (mm < 35) return '24–35mm';
    if (mm < 70) return '35–70mm';
    if (mm < 135) return '70–135mm';
    return '≥135mm';
}

export function ratingBucketOf(entry?: PhotoRating | null): number {
    if (!entry || entry.count <= 0 || entry.avg <= 0) return 0;
    return Math.min(5, Math.max(1, Math.round(entry.avg)));
}

const tagsOf = (photo: PhotoItem): string[] => (Array.isArray(photo.tags) ? photo.tags : []);

export function matchesPhotoFilters(photo: PhotoItem, filters: PhotoFilters, ratings: PhotoRatings = {}): boolean {
    const search = filters.search.trim().toLowerCase();
    if (search) {
        const haystack = [
            photo.title || '',
            photo.caption || '',
            photo.city || '',
            cameraOf(photo),
            lensOf(photo),
            ...(photo.albumSlugs || []),
            ...tagsOf(photo)
        ]
            .join(' ')
            .toLowerCase();
        if (!haystack.includes(search)) return false;
    }
    if (filters.album && !(photo.albumSlugs || []).includes(filters.album)) return false;
    if (filters.year && yearOf(photo) !== filters.year) return false;
    if (filters.camera && cameraOf(photo) !== filters.camera) return false;
    if (filters.lens && lensOf(photo) !== filters.lens) return false;
    if (filters.focal && focalBucket(photo) !== filters.focal) return false;
    if (filters.rating) {
        if (String(ratingBucketOf(ratings[photo.id])) !== filters.rating) return false;
    }
    const selected = filters.tags.filter(Boolean);
    if (selected.length) {
        const own = new Set(tagsOf(photo).map((tag) => tag.toLowerCase()));
        const mode = filters.tagMode === 'and' ? 'and' : 'or';
        const hit = mode === 'and' ? selected.every((tag) => own.has(tag.toLowerCase())) : selected.some((tag) => own.has(tag.toLowerCase()));
        if (!hit) return false;
    }
    return true;
}

export function filterPhotos(photos: PhotoItem[], filters: PhotoFilters, ratings: PhotoRatings = {}): PhotoItem[] {
    return photos.filter((photo) => matchesPhotoFilters(photo, filters, ratings));
}

function timeOf(photo: PhotoItem): number {
    const time = Date.parse(photo.dateTaken || '');
    return Number.isNaN(time) ? 0 : time;
}

export function sortPhotos(photos: PhotoItem[], order: 'newest' | 'oldest' = 'newest'): PhotoItem[] {
    return [...photos].sort((a, b) => (order === 'oldest' ? timeOf(a) - timeOf(b) : timeOf(b) - timeOf(a)));
}

export interface PhotoFacets {
    years: string[];
    cameras: string[];
    lenses: string[];
    focals: string[];
    tags: Array<{ tag: string; count: number }>;
}

export function photoFacets(photos: PhotoItem[]): PhotoFacets {
    const years = new Set<string>();
    const cameras = new Set<string>();
    const lenses = new Set<string>();
    const focals = new Set<string>();
    const tags = new Map<string, { tag: string; count: number }>();
    for (const photo of photos) {
        const year = yearOf(photo);
        if (year) years.add(year);
        const camera = cameraOf(photo);
        if (camera) cameras.add(camera);
        const lens = lensOf(photo);
        if (lens) lenses.add(lens);
        const focal = focalBucket(photo);
        if (focal) focals.add(focal);
        for (const tag of tagsOf(photo)) {
            const key = tag.toLowerCase();
            const entry = tags.get(key);
            if (entry) entry.count += 1;
            else tags.set(key, { tag, count: 1 });
        }
    }
    return {
        years: [...years].sort((a, b) => b.localeCompare(a)),
        cameras: [...cameras].sort((a, b) => a.localeCompare(b, 'zh-CN')),
        lenses: [...lenses].sort((a, b) => a.localeCompare(b, 'zh-CN')),
        focals: [...focals],
        tags: [...tags.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'))
    };
}

export function defaultPhotoFilters(overrides: Partial<PhotoFilters> = {}): PhotoFilters {
    return {
        search: '',
        album: '',
        year: '',
        camera: '',
        lens: '',
        focal: '',
        rating: '',
        tags: [],
        tagMode: 'or',
        ...overrides
    };
}

export function filtersFromParams(params: PhotosBlockParams): PhotoFilters {
    return defaultPhotoFilters({
        search: String(params.search ?? ''),
        album: String(params.album ?? ''),
        year: String(params.year ?? ''),
        camera: String(params.camera ?? ''),
        lens: String(params.lens ?? ''),
        focal: String(params.focal ?? ''),
        rating: String(params.rating ?? ''),
        tags: Array.isArray(params.tags) ? params.tags.map(String) : [],
        tagMode: params.tagMode === 'and' ? 'and' : 'or'
    });
}

/** 解析 photos 块匹配结果：锁定 ids 时只取公开照片；动态模式按 9 维筛选 + sort + limit。 */
export function resolvePhotos(data: PhotoData | null, params: PhotosBlockParams): { photos: PhotoItem[]; total: number; locked: boolean; ratingsAvailable: boolean; warning?: string } {
    const manifest = data?.manifest;
    if (!manifest) return { photos: [], total: 0, locked: Boolean(params.ids?.length), ratingsAvailable: false, warning: data?.warning };
    const ratings = data?.ratings || {};
    const locked = Boolean(params.ids?.length);
    if (locked) {
        const byId = new Map(manifest.photos.map((photo) => [photo.id, photo]));
        const photos = (params.ids || []).map((id) => byId.get(String(id))).filter((photo): photo is PhotoItem => Boolean(photo));
        return { photos: params.limit ? photos.slice(0, params.limit) : photos, total: photos.length, locked: true, ratingsAvailable: Boolean(data?.ratingsAvailable), warning: data?.warning };
    }
    const filtered = filterPhotos(manifest.photos, filtersFromParams(params), ratings);
    const sorted = sortPhotos(filtered, params.sort === 'oldest' ? 'oldest' : 'newest');
    const limit = params.limit && params.limit > 0 ? params.limit : 12;
    return {
        photos: sorted.slice(0, limit),
        total: filtered.length,
        locked: false,
        ratingsAvailable: Boolean(data?.ratingsAvailable),
        warning: data?.warning
    };
}

export function filterSummary(params: PhotosBlockParams): string {
    if (params.ids?.length) return `已锁定 ${params.ids.length} 张照片`;
    return summarizePhotoFilters(filtersFromParams(params));
}

export function albumTitles(manifest: PhotoManifest | null): Record<string, string> {
    const out: Record<string, string> = {};
    for (const album of manifest?.albums || []) out[album.slug] = album.title;
    return out;
}
