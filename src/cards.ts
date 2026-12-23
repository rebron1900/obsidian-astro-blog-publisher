/** 轻量卡片索引：兼容 cards-picker-index.json 与旧 cards-index.json。 */
import { CARD_KINDS, CARD_KIND_LABELS, type CardKind, type CardsPickerSnapshot, type PickerCard } from './types';

const KIND_SET = new Set<string>(CARD_KINDS);

function asString(value: unknown): string {
    return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

function plainText(value: unknown, max = 160): string {
    const text = String(value ?? '')
        .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
    return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function normalizeDate(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') {
        const ms = value < 1e12 ? value * 1000 : value;
        return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
    }
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const time = Date.parse(text);
    return Number.isNaN(time) ? text.slice(0, 10) : new Date(time).toISOString();
}

/** 只接受公开卡片；visibility 缺失或非 PUBLIC 一律拒绝（fail-closed）。 */
export function isPublicPickerCard(item: Partial<PickerCard> | null | undefined): boolean {
    if (!item || !KIND_SET.has(String(item.kind))) return false;
    const visibility = item.visibility;
    if (visibility === undefined || visibility === null || visibility === '') return false;
    return String(visibility).trim().toUpperCase() === 'PUBLIC';
}

function normalizeItem(raw: Record<string, unknown>, kind: CardKind): PickerCard | null {
    const id = asString(raw.id).trim();
    if (!id) return null;
    const item: PickerCard = {
        kind,
        id,
        rid: asString(raw.rid) || undefined,
        title: asString(raw.title).trim() || id,
        snippet: asString(raw.snippet) || undefined,
        date: normalizeDate(raw.date),
        thumb: asString(raw.thumb) || null,
        url: asString(raw.url) || null,
        tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => asString(tag)).filter(Boolean) : [],
        visibility: raw.visibility === undefined ? undefined : asString(raw.visibility)
    };
    return isPublicPickerCard(item) ? item : null;
}

function fromFullIndex(raw: Record<string, unknown>): PickerCard[] {
    const cards = raw.cards as Record<string, Record<string, { rid?: string; data?: Record<string, unknown> }>> | undefined;
    if (!cards || typeof cards !== 'object') return [];
    const items: PickerCard[] = [];
    for (const kind of CARD_KINDS) {
        for (const [id, entry] of Object.entries(cards[kind] || {})) {
            const data = entry?.data || {};
            let title = asString(data.title).trim() || id;
            let snippet = plainText(data.excerpt ?? data.content ?? data.comment_text ?? data.overview ?? data.caption);
            let date: string | null = normalizeDate(data.published_at ?? data.created_at ?? data.createdTs ?? data.created_time ?? data.date ?? data.start_date_local ?? data.start_date);
            let thumb: string | null = asString(data.feature_image ?? data.cover ?? data.coverUrl) || null;
            let url: string | null = null;
            let tags: string[] = [];
            if (kind === 'memo') {
                title = plainText(data.content, 40) || id;
                const image = Array.isArray(data.resourceList) ? data.resourceList.find((resource: Record<string, unknown>) => resource?.type === 'image') : null;
                thumb = image ? asString(image.externalLink ?? image.link).replace('https://social.1900.live/fileserver/', 'https://s3.996288.xyz/') || null : null;
            } else if (kind === 'neodb') {
                const item = (data.item || {}) as Record<string, unknown>;
                const localized = Array.isArray(item.localized_title) ? item.localized_title.find((entry: Record<string, unknown>) => entry?.lang === 'zh-cn') : null;
                title = asString(item.title_cn ?? item.title ?? localized?.text) || id;
                thumb = asString(item.cover_image_url) || null;
                url = asString(item.url) ? `https://neodb.social${asString(item.url)}` : null;
                tags = [item.category, data.shelf].map((tag) => asString(tag)).filter(Boolean);
            } else if (kind === 'strava') {
                const km = typeof data.distance === 'number' ? `${(data.distance / 1000).toFixed(2)} km` : '';
                const minutes = typeof data.moving_time === 'number' ? `${Math.round(data.moving_time / 60)} 分钟` : '';
                snippet = plainText([data.type, km, minutes].filter(Boolean).join(' · '));
                url = asString(data.url) || null;
                tags = [asString(data.type)].filter(Boolean);
            } else if (kind === 'reading') {
                const book = (data.book || {}) as Record<string, unknown>;
                title = asString(book.title) || id;
                snippet = plainText(book.description ?? data.date);
                date = normalizeDate(data.date);
                thumb = asString(book.cover) || null;
                tags = [book.author].map((tag) => asString(tag)).filter(Boolean);
            } else if (kind === 'media') {
                title = asString(data.title) || id;
                snippet = plainText(data.overview ?? data.seriesOverview);
                date = normalizeDate(data.lastPlayedAt);
                thumb = asString(data.cover) || null;
                tags = [data.type].map((tag) => asString(tag)).filter(Boolean);
            } else if (kind === 'health') {
                title = asString(data.id) || id;
                snippet = plainText([data.steps ? `${data.steps} 步` : '', data.restingHR ? `静息心率 ${data.restingHR}` : '', data.sleepSecs ? `睡眠 ${Math.round(Number(data.sleepSecs) / 360) / 10} h` : ''].filter(Boolean).join(' · '));
                date = normalizeDate(data.id);
            } else if (kind === 'music') {
                title = asString(data.id) || id;
                snippet = plainText(`${data.trackCount ?? 0} 首 · ${data.artists ?? 0} 位音乐人`);
                date = normalizeDate(data.id);
                const track = Array.isArray(data.tracks) ? data.tracks[0] : null;
                thumb = track ? asString(track.cover) || null : null;
            }
            const item: PickerCard = {
                kind,
                id,
                rid: entry?.rid,
                title: title || id,
                snippet: snippet || undefined,
                date,
                thumb,
                url,
                tags,
                visibility: 'PUBLIC'
            };
            if (isPublicPickerCard(item)) items.push(item);
        }
    }
    return items;
}

/**
 * 归一化两种索引：
 * - cards-picker-index.json：{ items: { kind: [...] } } 或 items 数组
 * - 旧 cards-index.json：{ cards: { kind: { id: { data } } } }
 */
export function normalizeCardsIndex(raw: unknown): CardsPickerSnapshot {
    if (Array.isArray(raw)) {
        const items = raw.map((entry) => normalizeItem(entry as Record<string, unknown>, asString((entry as Record<string, unknown>)?.kind).toLowerCase() as CardKind)).filter(Boolean) as PickerCard[];
        return { items };
    }
    if (!raw || typeof raw !== 'object') return { items: [] };
    const record = raw as Record<string, unknown>;
    let items: PickerCard[] = [];
    if (record.items) {
        if (Array.isArray(record.items)) {
            items = record.items
                .map((entry) => normalizeItem(entry as Record<string, unknown>, asString((entry as Record<string, unknown>)?.kind).toLowerCase() as CardKind))
                .filter(Boolean) as PickerCard[];
        } else if (typeof record.items === 'object') {
            for (const kind of CARD_KINDS) {
                const list = (record.items as Record<string, unknown>)[kind];
                if (!Array.isArray(list)) continue;
                for (const entry of list) {
                    const normalized = normalizeItem(entry as Record<string, unknown>, kind);
                    if (normalized) items.push(normalized);
                }
            }
        }
    } else if (record.cards) {
        items = fromFullIndex(record);
    }
    return {
        version: typeof record.version === 'number' ? record.version : undefined,
        source: typeof record.source === 'string' ? record.source : undefined,
        generatedAt: typeof record.generatedAt === 'string' ? record.generatedAt : undefined,
        counts: (record.counts || undefined) as CardsPickerSnapshot['counts'],
        total: typeof record.total === 'number' ? record.total : items.length,
        items
    };
}

export interface CardFilterOptions {
    kind?: CardKind | 'all';
    query?: string;
}

export function filterCards(items: PickerCard[], options: CardFilterOptions = {}): PickerCard[] {
    const kind = options.kind && options.kind !== 'all' ? options.kind : 'all';
    const query = String(options.query ?? '').trim().toLowerCase();
    return items.filter((item) => {
        if (kind !== 'all' && item.kind !== kind) return false;
        if (!query) return true;
        const haystack = [item.title, item.snippet, ...(item.tags || [])].join(' ').toLowerCase();
        return haystack.includes(query);
    });
}

function timeOf(item: PickerCard): number {
    if (!item.date) return 0;
    const time = Date.parse(item.date);
    return Number.isNaN(time) ? 0 : time;
}

export function sortCards(items: PickerCard[]): PickerCard[] {
    const kindOrder = new Map(CARD_KINDS.map((kind, index) => [kind, index]));
    return [...items].sort((a, b) => {
        const diff = timeOf(b) - timeOf(a);
        if (diff) return diff;
        const kindDiff = (kindOrder.get(a.kind) ?? 99) - (kindOrder.get(b.kind) ?? 99);
        if (kindDiff) return kindDiff;
        return a.id.localeCompare(b.id);
    });
}

export function cardKindLabel(kind: CardKind): string {
    return CARD_KIND_LABELS[kind] ?? kind;
}

export function paginateCards<T>(items: T[], page: number, pageSize: number): { page: number; pages: number; items: T[]; total: number } {
    const size = Math.max(1, Math.floor(pageSize));
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / size));
    const current = Math.min(Math.max(1, Math.floor(page)), pages);
    return { page: current, pages, total, items: items.slice((current - 1) * size, current * size) };
}

/** card 缺失时的 fallback 文案。 */
export function cardFallbackText(item: PickerCard | undefined, kind: CardKind, id: string, fallback?: string): string {
    if (fallback && fallback.trim()) return fallback.trim();
    if (item) return item.snippet ? `${item.title} — ${item.snippet}` : item.title;
    return `未找到公开卡片 ${cardKindLabel(kind)}：${id}`;
}

export interface CardPickerFilter {
    kind: CardKind | 'all';
    query: string;
    year: string;
    tag: string;
}

export interface CardPickerFacets {
    kinds: Array<{ kind: CardKind | 'all'; count: number }>;
    years: Array<{ value: string; count: number }>;
    tags: Array<{ tag: string; count: number }>;
    total: number;
}

const cardYear = (item: PickerCard): string => (/^(\d{4})/.exec(String(item.date ?? '')) || [])[1] || '';

/**
 * 卡片选择器的联动筛选：kind 计数随搜索词/年份/标签变化；
 * 年份与标签只在当前 kind + 搜索词范围内统计（不跨类型乱混），并做留一法（排除自身已选项）。
 */
export function cardPickerFacets(items: PickerCard[], filter: CardPickerFilter): CardPickerFacets {
    const kind = filter.kind && filter.kind !== 'all' ? filter.kind : 'all';
    const query = String(filter.query ?? '').trim().toLowerCase();
    const matchQuery = (item: PickerCard) => {
        if (!query) return true;
        return [item.title, item.snippet, ...(item.tags || [])].join(' ').toLowerCase().includes(query);
    };
    const inKind = (item: PickerCard) => kind === 'all' || item.kind === kind;
    const matchesTag = (item: PickerCard) => !filter.tag || (item.tags || []).some((tag) => tag.toLowerCase() === filter.tag.toLowerCase());
    const matchesYear = (item: PickerCard) => !filter.year || cardYear(item) === filter.year;

    const kinds: Array<{ kind: CardKind | 'all'; count: number }> = [{ kind: 'all', count: 0 }];
    for (const item of items) {
        if (!matchQuery(item) || !matchesYear(item) || !matchesTag(item)) continue;
        kinds[0].count += 1;
    }
    for (const cardKind of CARD_KINDS) {
        const count = items.filter((item) => item.kind === cardKind && matchQuery(item) && matchesYear(item) && matchesTag(item)).length;
        kinds.push({ kind: cardKind, count });
    }

    const yearCounts = new Map<string, number>();
    for (const item of items) {
        if (!inKind(item) || !matchQuery(item) || !matchesTag(item)) continue;
        const year = cardYear(item);
        if (year) yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
    }
    const years = [...yearCounts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.value.localeCompare(a.value));
    if (filter.year && !years.some((entry) => entry.value === filter.year)) years.unshift({ value: filter.year, count: 0 });

    const tagCounts = new Map<string, { tag: string; count: number }>();
    for (const item of items) {
        if (!inKind(item) || !matchQuery(item) || !matchesYear(item)) continue;
        for (const tag of new Set(item.tags || [])) {
            if (!tag) continue;
            const key = tag.toLowerCase();
            const entry = tagCounts.get(key);
            if (entry) entry.count += 1;
            else tagCounts.set(key, { tag, count: 1 });
        }
    }
    const tags = [...tagCounts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
    if (filter.tag && !tags.some((entry) => entry.tag.toLowerCase() === filter.tag.toLowerCase())) tags.push({ tag: filter.tag, count: 0 });

    const total = items.filter((item) => inKind(item) && matchQuery(item) && matchesYear(item) && matchesTag(item)).length;
    return { kinds, years, tags, total };
}

/** 按 kind / 搜索 / 年份 / 标签过滤卡片。 */
export function filterCardsAdvanced(items: PickerCard[], filter: CardPickerFilter): PickerCard[] {
    const kind = filter.kind && filter.kind !== 'all' ? filter.kind : 'all';
    const query = String(filter.query ?? '').trim().toLowerCase();
    return items.filter((item) => {
        if (kind !== 'all' && item.kind !== kind) return false;
        if (filter.year && cardYear(item) !== filter.year) return false;
        if (filter.tag && !(item.tags || []).some((tag) => tag.toLowerCase() === filter.tag.toLowerCase())) return false;
        if (!query) return true;
        return [item.title, item.snippet, ...(item.tags || [])].join(' ').toLowerCase().includes(query);
    });
}
