/** 插件共享类型：全部为公开可分享数据，不包含任何密钥。 */

export const CARD_KINDS = ['post', 'memo', 'neodb', 'strava', 'reading', 'media', 'health', 'music'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export const CARD_KIND_LABELS: Record<CardKind, string> = {
    post: '文章',
    memo: '随记',
    neodb: '书影音',
    strava: '运动',
    reading: '阅读',
    media: '观影',
    health: '健康',
    music: '音乐'
};

export interface PickerCard {
    kind: CardKind;
    id: string;
    rid?: string;
    title: string;
    snippet?: string;
    date?: string | null;
    thumb?: string | null;
    url?: string | null;
    tags?: string[];
    visibility?: string;
}

export interface CardsPickerSnapshot {
    version?: number;
    source?: string;
    generatedAt?: string;
    counts?: Partial<Record<CardKind, number>>;
    total?: number;
    items: PickerCard[];
}

export interface PhotoExif {
    make?: string;
    model?: string;
    lens?: string;
    fNumber?: number;
    exposureTime?: string;
    iso?: number;
    focalLength?: string;
}

export interface PhotoAlbum {
    id: string;
    slug: string;
    title: string;
    description?: string;
    coverUrl?: string | null;
    photoCount?: number;
    visibility?: string;
}

export interface PhotoItem {
    id: string;
    albumIds: string[];
    albumSlugs: string[];
    title?: string;
    caption?: string;
    width?: number;
    height?: number;
    dateTaken?: string | null;
    city?: string;
    exif?: PhotoExif;
    tags?: string[];
    originalUrl: string;
    thumbUrl: string;
    dominantColor?: string;
    visibility?: string;
}

export interface PhotoManifest {
    rev?: number;
    generatedAt?: string;
    albums: PhotoAlbum[];
    photos: PhotoItem[];
}

export interface PhotoRating {
    sum: number;
    count: number;
    avg: number;
}

export type PhotoRatings = Record<string, PhotoRating>;

export type TagMode = 'or' | 'and';
export type PhotoSort = 'newest' | 'oldest';

export interface PhotoFilters {
    search: string;
    album: string;
    year: string;
    camera: string;
    lens: string;
    focal: string;
    rating: string;
    tags: string[];
    tagMode: TagMode;
}

export interface PhotosBlockParams extends Partial<PhotoFilters> {
    ids?: string[];
    limit?: number;
    sort?: PhotoSort;
    caption?: string;
}

export interface PhotoData {
    manifest: PhotoManifest;
    ratings: PhotoRatings;
    ratingsAvailable: boolean;
    warning?: string;
}

export interface PickerDataResult<T> {
    data: T | null;
    source: 'local' | 'remote' | 'cache' | 'none';
    stale: boolean;
    error?: string;
}

export interface AstroBlogSettings {
    /** cards-picker-index.json 远程地址（可留空走本地） */
    cardsIndexUrl: string;
    /** cards-picker-index.json 本机路径（Vault 内相对路径或桌面绝对路径） */
    cardsIndexLocalPath: string;
    /** 本机缓存文件路径（Vault 内相对路径） */
    cardsCachePath: string;
    /** photo-api 公开 base，如 https://1900.live/photos-api */
    photoApiBase: string;
    /** 免令牌公开照片快照（仓库 src/data/photos.json 的 raw 地址）；主清单 401/不可用时使用 */
    photoManifestFallbackUrl: string;
    /** 照片缓存文件路径 */
    photoManifestCachePath: string;
    photoRatingsCachePath: string;
    /** photo-api 公开清单需要 X-Sync-Token 时，从 Vault 外的本机文件读取；绝不写入 data.json */
    photoSyncTokenFile: string;
    /** 动态 photos 块默认 limit */
    defaultLimit: number;
    /** 卡片选择器每页条数 */
    cardsPageSize: number;
    /** 网络超时（毫秒） */
    requestTimeoutMs: number;
}

export const DEFAULT_SETTINGS: AstroBlogSettings = {
    cardsIndexUrl: '',
    cardsIndexLocalPath: '',
    cardsCachePath: '.obsidian/plugins/astro-blog-publisher/cache/cards-picker-index.json',
    photoApiBase: 'https://1900.live/photos-api',
    photoManifestFallbackUrl: 'https://raw.githubusercontent.com/rebron1900/astro-book/main/src/data/photos.json',
    photoManifestCachePath: '.obsidian/plugins/astro-blog-publisher/cache/photo-manifest.json',
    photoRatingsCachePath: '.obsidian/plugins/astro-blog-publisher/cache/photo-ratings.json',
    photoSyncTokenFile: '~/.astro-blog-publisher.json',
    defaultLimit: 12,
    cardsPageSize: 40,
    requestTimeoutMs: 15000
};
