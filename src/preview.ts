/** Live Preview / 阅读视图共用的短代码预览描述（纯函数，可在 Node 测试）。 */
import { cardFallbackText, cardKindLabel } from './cards';
import { filterSummary, resolvePhotos } from './photos';
import { findFencedBlocks, parseShortcodes } from './shortcodes';
import type { FencedBlock, ParsedShortcode } from './shortcodes';
import type { PhotoData, PickerCard } from './types';

export interface PreviewContext {
    cards: PickerCard[];
    photoData: PhotoData | null;
}

export interface GalleryPreviewModel {
    type: 'gallery';
    images: Array<{ src: string; alt?: string }>;
    caption?: string;
}

export interface PreviewPhotoItem {
    id: string;
    thumbUrl: string;
    originalUrl?: string;
    title?: string;
    caption?: string;
    width?: number;
    height?: number;
    dateTaken?: string | null;
    focalLength?: string;
    fNumber?: number;
}

export interface PhotosPreviewModel {
    type: 'photos';
    photos: PreviewPhotoItem[];
    total: number;
    locked: boolean;
    summary: string;
    ratingsAvailable: boolean;
    warning?: string;
    caption?: string;
}

const pad2 = (n: number) => String(Math.max(0, n)).padStart(2, '0');

/** 与站点一致：仅动态筛选且 total > 已展示照片数时，胶片条末尾才出现「查看全部」。 */
export function shouldShowPhotosMore(model: Pick<PhotosPreviewModel, 'locked' | 'total' | 'photos'>): boolean {
    return !model.locked && model.total > model.photos.length;
}

/** 与站点一致的底部信息：日期 MM-DD 与焦段/光圈（只展示真实存在的字段，不编造 EXIF）。 */
export function photoMetaText(photo?: Pick<PreviewPhotoItem, 'dateTaken' | 'focalLength' | 'fNumber'> | null): string {
    if (!photo) return '';
    const raw = photo.dateTaken ? String(photo.dateTaken) : '';
    const date = raw.length >= 10 ? raw.slice(5, 10) : '';
    const exif = [
        photo.focalLength ? String(photo.focalLength) : '',
        typeof photo.fNumber === 'number' ? `f/${photo.fNumber}` : ''
    ].filter(Boolean).join(' · ');
    return [date, exif].filter(Boolean).join(' · ');
}

/** 计数位于 EXIF 信息之后：有 EXIF/日期时带前置 ` · ` 分隔。 */
export function reelCounterText(index: number, length: number, hasMeta: boolean): string {
    const counter = `${pad2(index + 1)} / ${pad2(length)}`;
    return hasMeta ? ` · ${counter}` : counter;
}

/** 与站点 chunkGalleryRows 一致的等高行切分（防末行孤图）。 */
export function chunkGalleryPreviewRows<T>(items: readonly T[], maxPerRow = 3): T[][] {
    const size = Math.max(1, Math.floor(maxPerRow));
    const rows: T[][] = [];
    for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
    const last = rows[rows.length - 1];
    const prev = rows[rows.length - 2];
    if (last && prev && last.length === 1 && prev.length === size) {
        last.unshift(prev.pop() as T);
    }
    return rows;
}

/** 代码块后紧跟（或隔一个空行）的 `*介绍*` 行；与站点 block-captions 折叠规则对应。 */
export function trailingItalicCaption(markdown: string, block: FencedBlock): string | undefined {
    const lines = String(markdown ?? '').slice(block.end).split('\n');
    const isBlank = (idx: number) => idx < lines.length && lines[idx].trim() === '';
    const candidateIdx = isBlank(1) && !isBlank(2) ? 2 : 1;
    const text = candidateIdx < lines.length ? lines[candidateIdx].trim() : '';
    const match = text.match(/^\*([^*]+)\*$/);
    if (!match || !match[1].trim()) return undefined;
    return match[1].replace(/\\\*/g, '*').replace(/\\\\/g, '\\').trim() || undefined;
}

export interface CardPreviewModel {
    type: 'card';
    kind: string;
    kindLabel: string;
    id: string;
    title: string;
    snippet?: string;
    date?: string | null;
    thumb?: string | null;
    url?: string | null;
    fallback: string;
    missing: boolean;
}

export interface BookmarkPreviewModel {
    type: 'bookmark';
    url: string;
    title: string;
    description?: string;
    author?: string;
    publisher?: string;
    thumbnail?: string;
}

export interface EmbedPreviewModel {
    type: 'embed';
    src: string;
    title: string;
}

export interface VideoPreviewModel {
    type: 'video';
    src: string;
    poster?: string;
    width?: number;
    height?: number;
}

export type PreviewModel = GalleryPreviewModel | PhotosPreviewModel | CardPreviewModel | BookmarkPreviewModel | EmbedPreviewModel | VideoPreviewModel;

function hostOf(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return url;
    }
}

export { hostOf };

/** 由解析出的短代码块生成预览模型。 */
export function buildPreviewModel(parsed: ParsedShortcode, context: PreviewContext): PreviewModel {
    if (parsed.lang === 'gallery') {
        return { type: 'gallery', images: parsed.images };
    }
    if (parsed.lang === 'photos') {
        const result = resolvePhotos(context.photoData, parsed.params);
        return {
            type: 'photos',
            photos: result.photos.map((photo) => ({
                id: photo.id,
                thumbUrl: photo.thumbUrl,
                originalUrl: photo.originalUrl,
                title: photo.title,
                caption: photo.caption,
                width: photo.width,
                height: photo.height,
                dateTaken: photo.dateTaken ?? null,
                focalLength: photo.exif?.focalLength,
                fNumber: photo.exif?.fNumber
            })),
            total: result.total,
            locked: result.locked,
            summary: filterSummary(parsed.params),
            ratingsAvailable: result.ratingsAvailable,
            warning: result.warning,
            caption: parsed.params.caption || undefined
        };
    }
    if (parsed.lang === 'card') {
        const item = context.cards.find((card) => card.kind === parsed.kind && card.id === parsed.id);
        return {
            type: 'card',
            kind: parsed.kind,
            kindLabel: cardKindLabel(parsed.kind),
            id: parsed.id,
            title: item?.title || parsed.id,
            snippet: item?.snippet,
            date: item?.date ?? null,
            thumb: item?.thumb ?? null,
            url: item?.url ?? null,
            fallback: cardFallbackText(item, parsed.kind, parsed.id, parsed.fallback),
            missing: !item
        };
    }
    if (parsed.lang === 'bookmark') {
        return {
            type: 'bookmark',
            url: parsed.fields.url,
            title: parsed.fields.title || parsed.fields.url,
            description: parsed.fields.description,
            author: parsed.fields.author,
            publisher: parsed.fields.publisher,
            thumbnail: parsed.fields.thumbnail
        };
    }
    if (parsed.lang === 'embed') {
        return { type: 'embed', src: parsed.src, title: parsed.title || hostOf(parsed.src) || '嵌入内容' };
    }
    return { type: 'video', src: parsed.src, poster: parsed.poster, width: parsed.width, height: parsed.height };
}

export interface PreviewBlock {
    block: FencedBlock;
    model: PreviewModel;
    raw: string;
}

/** 解析全文中的短代码预览（阅读视图处理器/测试用）。 */
export function collectPreviewBlocks(markdown: string, context: PreviewContext): PreviewBlock[] {
    return parseShortcodes(markdown).map(({ block, parsed }) => {
        const raw = markdown.slice(block.start, block.end);
        const model = buildPreviewModel(parsed, context);
        if (model.type === 'photos' || model.type === 'gallery') {
            const italic = trailingItalicCaption(markdown, block);
            if (!model.caption && italic) model.caption = italic;
        }
        return { block, model, raw };
    });
}

/** 光标是否在块内（含围栏行）；用于“光标进入源码时退回编辑”。 */
export function isCursorInsideBlock(block: FencedBlock, from: number, to: number): boolean {
    return from <= block.end + 3 && to >= block.start;
}

/** 需要预览的块：光标不在块内。 */
export function previewableBlocks(markdown: string, from: number, to: number): FencedBlock[] {
    return parseShortcodes(markdown)
        .map(({ block }) => block)
        .filter((block) => !isCursorInsideBlock(block, from, to));
}

/** 扫描 Markdown 图片语法（跳过 fenced 短代码/代码块内部）。 */
export interface MarkdownImage {
    alt: string;
    url: string;
    start: number;
    end: number;
}

export function findMarkdownImages(markdown: string): MarkdownImage[] {
    const source = String(markdown ?? '');
    const blocks = findFencedBlocks(source).map((block) => [block.start, block.end + 3] as const);
    const inBlock = (index: number) => blocks.some(([start, end]) => index >= start && index < end);
    const images: MarkdownImage[] = [];
    const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
        if (inBlock(match.index)) continue;
        images.push({ alt: match[1], url: match[2], start: match.index, end: match.index + match[0].length });
    }
    return images;
}

/** 图片地址是否属于已知图片域（仅用于提示，不阻止其它安全 http(s) 图片）。 */
export function isKnownImageHost(url: string): boolean {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return ['s3.996288.xyz', 'photos.996288.xyz', 'cdn.1900.live', 'images.unsplash.com'].some((known) => host === known || host.endsWith(`.${known}`));
    } catch {
        return false;
    }
}
