/** UI 纯逻辑：数字校验、数据状态文案、键盘索引与已选筛选 Chip（便于单测，不依赖 DOM）。 */
import type { PhotoFilters } from '../types';

export interface NumberFieldResult {
    /** 合法时为数字，否则 null（调用方不得保存非法值）。 */
    value: number | null;
    /** 非法时的内联提示文案，合法时为空串。 */
    error: string;
}

export function integerRangeError(min: number, max: number): string {
    return `请输入 ${min} 到 ${max} 之间的整数`;
}

/** 严格整数校验：空串、小数、越界、非数字都返回可读提示，绝不静默忽略。 */
export function validateInteger(raw: string, min: number, max: number): NumberFieldResult {
    const text = String(raw ?? '').trim();
    const error = integerRangeError(min, max);
    if (!text || !/^[+-]?\d+$/.test(text)) return { value: null, error };
    const value = Number(text);
    if (!Number.isInteger(value) || value < min || value > max) return { value: null, error };
    return { value, error: '' };
}

export function formatCount(value: number): string {
    const count = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    return count.toLocaleString('en-US');
}

export function relativeAge(now: number, at?: number): string {
    if (!at || !Number.isFinite(at) || at <= 0) return '';
    const diff = Math.max(0, now - at);
    const minute = 60_000;
    if (diff < minute) return '刚刚';
    if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`;
    if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`;
    return `${Math.floor(diff / (24 * 60 * minute))} 天前`;
}

export type DataSourceKind = 'local' | 'remote' | 'cache' | 'none' | '';

export interface DataStatusInput {
    /** 卡片条数 / 照片张数 */
    count: number;
    /** 照片清单的相册数 */
    albums?: number;
    source: DataSourceKind;
    stale?: boolean;
    loadedAt?: number;
    error?: string;
    /** 照片清单是否降级为免令牌公开快照 */
    fallbackUsed?: boolean;
    /** 评分数据是否可用（false 时展示“评分暂不可用”） */
    ratingsAvailable?: boolean;
}

export interface DataStatusText {
    /** 主数字文案，如 “5,214 条公开卡片” / “1,428 张 · 18 个相册” */
    countText: string;
    /** 来源与更新时间，如 “来源：本地缓存 · 2 分钟前更新” */
    sourceText: string;
    /** 异常/降级提示，无则为空串 */
    note: string;
    tone: 'ok' | 'warn' | 'error';
}

const SOURCE_LABELS: Record<Exclude<DataSourceKind, ''>, string> = {
    local: '本机文件',
    remote: '远程公开接口',
    cache: '本地缓存',
    none: '暂无可用数据源'
};

export function describeDataStatus(kind: 'cards' | 'photos', input: DataStatusInput, now = Date.now()): DataStatusText {
    const countText =
        kind === 'cards'
            ? `${formatCount(input.count)} 条公开卡片`
            : `${formatCount(input.count)} 张 · ${formatCount(input.albums ?? 0)} 个相册`;
    const labels: string[] = [];
    if (input.source) labels.push(SOURCE_LABELS[input.source]);
    if (kind === 'photos' && input.fallbackUsed) labels.push('免令牌公开快照');
    if (input.stale) labels.push('使用旧缓存');
    const age = relativeAge(now, input.loadedAt);
    const sourceText = `${labels.length ? labels.join(' · ') : '尚未加载'}${age ? ` · ${age}更新` : ''}`;
    const notes: string[] = [];
    if (kind === 'photos' && input.ratingsAvailable === false) notes.push('评分暂不可用');
    if (input.error && input.error !== '使用本地缓存') notes.push(input.error);
    const degraded = Boolean(input.error) || Boolean(input.stale) || input.ratingsAvailable === false;
    const tone: DataStatusText['tone'] = degraded ? (input.count > 0 ? 'warn' : 'error') : 'ok';
    return { countText, sourceText, note: notes.filter(Boolean).join('；'), tone };
}

/** 键盘上下移动的循环索引：current 为 -1 表示尚未选中。 */
export function nextIndex(current: number, delta: number, length: number): number {
    if (length <= 0) return -1;
    if (current < 0 || current >= length) return delta > 0 ? 0 : length - 1;
    return (current + delta + length) % length;
}

export interface FilterChip {
    /** 用于移除该条件的稳定标识：tag:<标签名> 或字段名 */
    key: string;
    label: string;
}

const FILTER_LABELS: Array<{ key: 'album' | 'year' | 'camera' | 'lens' | 'focal' | 'rating'; label: string }> = [
    { key: 'album', label: '相册' },
    { key: 'year', label: '年份' },
    { key: 'camera', label: '相机' },
    { key: 'lens', label: '镜头' },
    { key: 'focal', label: '焦段' },
    { key: 'rating', label: '评分' }
];

/** 当前生效的筛选条件（照片选择器顶部 Chip 条）。仅列出真正收窄结果的条件。 */
export function photoFilterChips(filters: PhotoFilters, sortOrder: 'newest' | 'oldest' = 'newest'): FilterChip[] {
    const chips: FilterChip[] = [];
    const search = String(filters.search ?? '').trim();
    if (search) chips.push({ key: 'search', label: `搜索「${search}」` });
    for (const { key, label } of FILTER_LABELS) {
        const value = String(filters[key] ?? '').trim();
        if (value) chips.push({ key, label: `${label}：${value}` });
    }
    for (const tag of filters.tags ?? []) {
        const name = String(tag ?? '').trim();
        if (name) chips.push({ key: `tag:${name}`, label: `#${name}` });
    }
    if ((filters.tags ?? []).length > 1) {
        chips.push({ key: 'tagMode', label: filters.tagMode === 'and' ? '标签：全部匹配' : '标签：任一匹配' });
    }
    if (sortOrder === 'oldest') chips.push({ key: 'sort', label: '排序：最早优先' });
    return chips;
}
