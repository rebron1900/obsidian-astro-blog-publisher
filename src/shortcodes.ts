/**
 * 与一期 `astro-book-photos/scripts/lib/blog-sync.mjs` 严格对齐的短代码解析/序列化。
 *
 * 输出约定（T5）：
 * - gallery：每行 `src | alt`
 * - photos：`search/album/year/camera/lens/focal/rating/tags/tagMode/sort/limit`，
 *   锁定模式只写 `ids: [...]`
 * - card：`kind` / `id` / 可选 `fallback`
 * - bookmark / embed / video：key: value
 * 所有字符串写双引号，能同时被 blog-sync 的 YAML(JSON_SCHEMA) 与按行 fallback 解析。
 */
import { sanitizeSafeUrl } from './security';
import { CARD_KINDS, type CardKind, type PhotoFilters, type PhotosBlockParams } from './types';

export const SHORTCODE_LANGS = ['gallery', 'photos', 'card', 'bookmark', 'embed', 'video'] as const;
export type ShortcodeLang = (typeof SHORTCODE_LANGS)[number];

export function isShortcodeLang(value: string): value is ShortcodeLang {
    return (SHORTCODE_LANGS as readonly string[]).includes(value);
}

const SIMPLE_SCALAR = /^[A-Za-z0-9_./:@%+=~-]+$/;

function yamlScalar(value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    const text = String(value ?? '');
    if (text === '') return '""';
    // 字符串统一加双引号：URL 里的冒号、标题里的 # 都不会破坏 YAML
    return JSON.stringify(text);
}

function yamlLine(key: string, value: unknown): string {
    if (Array.isArray(value)) {
        return `${key}: [${value.map((entry) => yamlScalar(entry)).join(', ')}]`;
    }
    return `${key}: ${yamlScalar(value)}`;
}

export function fence(lang: ShortcodeLang, body: string): string {
    return '```' + lang + '\n' + body.replace(/\s+$/, '') + '\n```';
}

/** 相册介绍压平为单行文本（去掉换行与首尾空白）。 */
export function cleanCaptionText(value: unknown): string {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/** 生成围栏后紧跟的斜体图注段落 `*介绍*`（转义内部反斜杠与星号，避免提前闭合斜体）。 */
export function wrapItalicCaption(caption: unknown): string {
    const text = cleanCaptionText(caption).replace(/\\/g, '\\\\').replace(/\*/g, '\\*');
    return text ? `*${text}*` : '';
}

export interface GalleryImage {
    src: string;
    alt?: string;
}

/** 生成 gallery 块；不安全 URL 会被拒绝（抛错）。可选介绍写为块后 `*介绍*` 行（站点自动折叠为图注）。 */
export function serializeGallery(images: GalleryImage[], caption?: string): string {
    const lines: string[] = [];
    for (const image of images) {
        const src = sanitizeSafeUrl(image.src);
        if (!src) throw new Error(`gallery 图片地址不安全：${image.src}`);
        const alt = String(image.alt ?? '').replace(/\r?\n/g, ' ').trim();
        lines.push(alt ? `${src} | ${alt}` : src);
    }
    if (!lines.length) throw new Error('gallery 至少需要一张图片');
    const block = fence('gallery', lines.join('\n'));
    const italic = wrapItalicCaption(caption);
    return italic ? `${block}\n\n${italic}` : block;
}

const PHOTO_STRING_KEYS = ['search', 'album', 'year', 'camera', 'lens', 'focal', 'rating'] as const;
const PHOTO_KEYS_ORDER = ['search', 'album', 'year', 'camera', 'lens', 'focal', 'rating', 'tags', 'tagMode', 'sort', 'limit'] as const;

/** 生成 photos 块；locked 模式只输出 ids（若填了介绍则同时保留 caption）。 */
export function serializePhotos(params: PhotosBlockParams, lockedIds?: string[]): string {
    const caption = cleanCaptionText(params.caption);
    if (caption.length > 500) throw new Error('photos caption 长度不能超过 500 字');
    const ids = (lockedIds ?? params.ids ?? []).map((id) => String(id).trim()).filter(Boolean);
    if (ids.length) {
        const lockedLines = [yamlLine('ids', [...new Set(ids)])];
        if (caption) lockedLines.push(yamlLine('caption', caption));
        return fence('photos', lockedLines.join('\n'));
    }
    const lines: string[] = [];
    for (const key of PHOTO_KEYS_ORDER) {
        if (key === 'tags') {
            const tags = (params.tags ?? []).map((tag) => String(tag).trim()).filter(Boolean);
            if (tags.length) lines.push(yamlLine('tags', [...new Set(tags)]));
            continue;
        }
        if (key === 'tagMode') {
            if (params.tagMode) lines.push(yamlLine('tagMode', params.tagMode === 'and' ? 'and' : 'or'));
            continue;
        }
        if (key === 'sort') {
            if (params.sort) lines.push(yamlLine('sort', params.sort === 'oldest' ? 'oldest' : 'newest'));
            continue;
        }
        if (key === 'limit') {
            if (params.limit !== undefined && params.limit !== null) {
                const limit = Number(params.limit);
                if (!Number.isInteger(limit) || limit <= 0 || limit > 500) throw new Error('photos limit 必须是 1..500 的整数');
                lines.push(yamlLine('limit', limit));
            }
            continue;
        }
        const value = params[key as keyof PhotosBlockParams];
        if (typeof value === 'string' && value.trim()) lines.push(yamlLine(key, value.trim()));
    }
    if (caption) lines.push(yamlLine('caption', caption));
    return fence('photos', lines.join('\n'));
}

export interface CardBlockInput {
    kind: CardKind;
    id: string;
    fallback?: string;
}

export function serializeCard(input: CardBlockInput): string {
    const kind = String(input.kind ?? '').trim().toLowerCase() as CardKind;
    if (!(CARD_KINDS as readonly string[]).includes(kind)) throw new Error(`card kind 不合法：${input.kind}`);
    const id = String(input.id ?? '').trim();
    if (!id) throw new Error('card 缺少 id');
    const lines = [yamlLine('kind', kind), yamlLine('id', id)];
    if (input.fallback && input.fallback.trim()) lines.push(yamlLine('fallback', input.fallback.trim()));
    return fence('card', lines.join('\n'));
}

export interface BookmarkFields {
    url: string;
    title?: string;
    description?: string;
    author?: string;
    publisher?: string;
    icon?: string;
    thumbnail?: string;
}

export function serializeBookmark(fields: BookmarkFields): string {
    const url = sanitizeSafeUrl(fields.url);
    if (!url) throw new Error('bookmark 缺少安全的 url');
    const values: Array<[string, unknown]> = [
        ['url', url],
        ['title', fields.title],
        ['description', fields.description],
        ['author', fields.author],
        ['publisher', fields.publisher],
        ['icon', fields.icon ? sanitizeSafeUrl(fields.icon) : ''],
        ['thumbnail', fields.thumbnail ? sanitizeSafeUrl(fields.thumbnail) : '']
    ];
    return fence(
        'bookmark',
        values
            .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
            .map(([key, value]) => yamlLine(key, value))
            .join('\n')
    );
}

export function serializeEmbed(input: { src: string; title?: string }): string {
    const src = sanitizeSafeUrl(input.src);
    if (!src) throw new Error('embed 缺少安全的 src');
    const lines = [yamlLine('src', src)];
    if (input.title && input.title.trim()) lines.push(yamlLine('title', input.title.trim()));
    return fence('embed', lines.join('\n'));
}

export function serializeVideo(input: { src: string; poster?: string; width?: number; height?: number }): string {
    const src = sanitizeSafeUrl(input.src);
    if (!src) throw new Error('video 缺少安全的 src');
    const lines = [yamlLine('src', src)];
    const poster = input.poster ? sanitizeSafeUrl(input.poster) : '';
    if (poster) lines.push(yamlLine('poster', poster));
    if (input.width) lines.push(yamlLine('width', Math.round(input.width)));
    if (input.height) lines.push(yamlLine('height', Math.round(input.height)));
    return fence('video', lines.join('\n'));
}

/* ------------------------------ 解析（预览用） ------------------------------ */

function parseQuoted(value: string): string {
    const text = value.trim();
    if (!text) return '';
    if (text.startsWith('"') && text.endsWith('"')) {
        try {
            return JSON.parse(text);
        } catch {
            return text.slice(1, -1);
        }
    }
    if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
    return text;
}

export function parseFlowArray(value: string): string[] {
    const text = value.trim();
    if (!text.startsWith('[') || !text.endsWith(']')) {
        return text ? [parseQuoted(text)] : [];
    }
    const inner = text.slice(1, -1);
    const parts: string[] = [];
    let current = '';
    let quote = '';
    for (let i = 0; i < inner.length; i += 1) {
        const ch = inner[i];
        if (quote) {
            current += ch;
            if (ch === '\\') {
                current += inner[i + 1] ?? '';
                i += 1;
            } else if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            current += ch;
            continue;
        }
        if (ch === ',') {
            if (current.trim()) parts.push(parseQuoted(current));
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.trim()) parts.push(parseQuoted(current));
    return parts.filter(Boolean);
}

/** 解析 key: value 行（与插件输出、T5 常见写法兼容）。 */
export function parseKeyValueBlock(body: string): Record<string, string | string[]> {
    const out: Record<string, string | string[]> = {};
    let lastKey = '';
    for (const rawLine of String(body ?? '').split(/\r?\n/)) {
        const line = rawLine.trimEnd();
        if (!line.trim()) continue;
        const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
        if (match) {
            lastKey = match[1];
            const rest = match[2].trim();
            if (rest.startsWith('[') && rest.endsWith(']')) out[lastKey] = parseFlowArray(rest);
            else out[lastKey] = parseQuoted(rest);
            continue;
        }
        if (lastKey && /^\s+\S/.test(rawLine) && typeof out[lastKey] === 'string') {
            out[lastKey] = `${out[lastKey]}\n${line.trim()}`;
        }
    }
    return out;
}

export interface FencedBlock {
    lang: string;
    body: string;
    start: number;
    end: number;
    startLine: number;
    endLine: number;
}

/** 找出 Markdown 中的所有 fenced 块（偏移按原文字符串计算）。 */
export function findFencedBlocks(markdown: string): FencedBlock[] {
    const source = String(markdown ?? '');
    const lines = source.split('\n');
    const blocks: FencedBlock[] = [];
    let offset = 0;
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        const open = line.match(/^```([A-Za-z0-9_-]+)\s*$/);
        if (!open) {
            offset += line.length + 1;
            i += 1;
            continue;
        }
        const lang = open[1].toLowerCase();
        const start = offset;
        const startLine = i;
        offset += line.length + 1;
        i += 1;
        const bodyLines: string[] = [];
        let closed = false;
        while (i < lines.length) {
            if (/^```\s*$/.test(lines[i])) {
                const end = offset; // 闭合围栏之前
                const endLine = i;
                blocks.push({ lang, body: bodyLines.join('\n'), start, end, startLine, endLine });
                offset += lines[i].length + 1;
                i += 1;
                closed = true;
                break;
            }
            bodyLines.push(lines[i]);
            offset += lines[i].length + 1;
            i += 1;
        }
        if (!closed) break;
    }
    return blocks;
}

export interface GalleryBlockPreview {
    lang: 'gallery';
    images: GalleryImage[];
}

export interface PhotosBlockPreview {
    lang: 'photos';
    params: PhotosBlockParams;
    locked: boolean;
}

export interface CardBlockPreview {
    lang: 'card';
    kind: CardKind;
    id: string;
    fallback?: string;
}

export interface BookmarkBlockPreview {
    lang: 'bookmark';
    fields: BookmarkFields;
}

export interface EmbedBlockPreview {
    lang: 'embed';
    src: string;
    title?: string;
}

export interface VideoBlockPreview {
    lang: 'video';
    src: string;
    poster?: string;
    width?: number;
    height?: number;
}

export type ParsedShortcode =
    | GalleryBlockPreview
    | PhotosBlockPreview
    | CardBlockPreview
    | BookmarkBlockPreview
    | EmbedBlockPreview
    | VideoBlockPreview;

export function parseShortcodeBlock(lang: string, body: string): ParsedShortcode | null {
    const name = lang.toLowerCase();
    if (name === 'gallery') {
        const images: GalleryImage[] = [];
        for (const line of String(body ?? '').split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const [srcPart, ...altParts] = trimmed.split('|');
            const src = sanitizeSafeUrl(srcPart.trim());
            if (!src) continue;
            images.push({ src, alt: altParts.join('|').trim() || undefined });
        }
        return { lang: 'gallery', images };
    }
    if (name === 'photos') {
        const raw = parseKeyValueBlock(body);
        const params: PhotosBlockParams = {};
        for (const key of ['search', 'album', 'year', 'camera', 'lens', 'focal', 'rating', 'tagMode', 'sort'] as const) {
            const value = raw[key];
            if (typeof value === 'string' && value.trim()) (params as Record<string, unknown>)[key] = value.trim();
        }
        if (Array.isArray(raw.tags)) params.tags = raw.tags;
        else if (typeof raw.tags === 'string' && raw.tags.trim()) params.tags = raw.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
        if (typeof raw.ids === 'string' || Array.isArray(raw.ids)) {
            params.ids = Array.isArray(raw.ids) ? raw.ids : [raw.ids];
        }
        if (raw.limit !== undefined) {
            const limit = Number(Array.isArray(raw.limit) ? raw.limit[0] : raw.limit);
            if (Number.isInteger(limit) && limit > 0) params.limit = limit;
        }
        if (params.sort && params.sort !== 'oldest' && params.sort !== 'newest') delete (params as { sort?: string }).sort;
        if (params.tagMode && params.tagMode !== 'and' && params.tagMode !== 'or') params.tagMode = 'or';
        const rawCaption = cleanCaptionText(raw.caption);
        if (rawCaption) params.caption = rawCaption;
        return { lang: 'photos', params, locked: Boolean(params.ids?.length) };
    }
    if (name === 'card') {
        const raw = parseKeyValueBlock(body);
        const kind = String(Array.isArray(raw.kind) ? raw.kind[0] : raw.kind ?? '').trim().toLowerCase() as CardKind;
        const id = String(Array.isArray(raw.id) ? raw.id[0] : raw.id ?? '').trim();
        if (!(CARD_KINDS as readonly string[]).includes(kind) || !id) return null;
        const fallback = raw.fallback ? String(Array.isArray(raw.fallback) ? raw.fallback[0] : raw.fallback) : undefined;
        return { lang: 'card', kind, id, fallback };
    }
    if (name === 'bookmark') {
        const raw = parseKeyValueBlock(body);
        const scalar = (key: string) => String(Array.isArray(raw[key]) ? raw[key][0] : raw[key] ?? '').trim();
        const url = sanitizeSafeUrl(scalar('url'));
        if (!url) return null;
        return {
            lang: 'bookmark',
            fields: {
                url,
                title: scalar('title') || undefined,
                description: scalar('description') || undefined,
                author: scalar('author') || undefined,
                publisher: scalar('publisher') || undefined,
                icon: sanitizeSafeUrl(scalar('icon')) || undefined,
                thumbnail: sanitizeSafeUrl(scalar('thumbnail')) || undefined
            }
        };
    }
    if (name === 'embed') {
        const raw = parseKeyValueBlock(body);
        const src = sanitizeSafeUrl(String(Array.isArray(raw.src) ? raw.src[0] : raw.src ?? '').trim());
        if (!src) return null;
        return { lang: 'embed', src, title: String(Array.isArray(raw.title) ? raw.title[0] : raw.title ?? '').trim() || undefined };
    }
    if (name === 'video') {
        const raw = parseKeyValueBlock(body);
        const src = sanitizeSafeUrl(String(Array.isArray(raw.src) ? raw.src[0] : raw.src ?? '').trim());
        if (!src) return null;
        const poster = sanitizeSafeUrl(String(Array.isArray(raw.poster) ? raw.poster[0] : raw.poster ?? '').trim());
        const width = Number(Array.isArray(raw.width) ? raw.width[0] : raw.width);
        const height = Number(Array.isArray(raw.height) ? raw.height[0] : raw.height);
        return {
            lang: 'video',
            src,
            poster: poster || undefined,
            width: Number.isFinite(width) && width > 0 ? Math.round(width) : undefined,
            height: Number.isFinite(height) && height > 0 ? Math.round(height) : undefined
        };
    }
    return null;
}

/** 解析整段 Markdown 中的博客短代码（只返回可识别的块）。 */
export function parseShortcodes(markdown: string): Array<{ block: FencedBlock; parsed: ParsedShortcode }> {
    const out: Array<{ block: FencedBlock; parsed: ParsedShortcode }> = [];
    for (const block of findFencedBlocks(markdown)) {
        if (!isShortcodeLang(block.lang)) continue;
        const parsed = parseShortcodeBlock(block.lang, block.body);
        if (parsed) out.push({ block, parsed });
    }
    return out;
}

/** 是否为 photos 的静态 ids 锁定块。 */
export function isLockedPhotosParams(params: PhotosBlockParams): boolean {
    return Boolean(params.ids && params.ids.length);
}

/** 生成可读的筛选摘要（Modal / 预览共用）。 */
export function summarizePhotoFilters(params: PhotoFilters): string {
    const parts: string[] = [];
    if (params.search) parts.push(`搜索「${params.search}」`);
    if (params.album) parts.push(`相册 ${params.album}`);
    if (params.year) parts.push(`${params.year} 年`);
    if (params.camera) parts.push(params.camera);
    if (params.lens) parts.push(params.lens);
    if (params.focal) parts.push(params.focal);
    if (params.rating) parts.push(params.rating === '0' ? '未评分' : `${params.rating} 星`);
    if (params.tags.length) parts.push(`标签 ${params.tags.join(params.tagMode === 'and' ? ' + ' : ' / ')}`);
    return parts.join(' · ') || '全部公开照片';
}
