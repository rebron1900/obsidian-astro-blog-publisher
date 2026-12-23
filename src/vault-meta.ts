/**
 * 从 Vault 里已有博客文章抽取可复用元数据（tags / places / albums），供新建文章时做
 * 「搜索过滤 + 高频优先」的建议，而不是把 115 个标签一次摊开。
 *
 * 纯函数，便于单测：输入 markdown 文本，输出按使用频次降序的值列表。
 */

export interface BlogMetaLists {
    tags: string[];
    places: string[];
    albums: string[];
}

export interface BlogMetaCounts {
    tags: string[];
    places: string[];
    albums: string[];
}

const FRONTMATTER_KEYS = ['tags', 'places', 'albums'] as const;

/** 内部标记不是可复用标签：`#相册-xxx`、`#post-toc` 之类。 */
export function isInternalTag(tag: string): boolean {
    const value = String(tag || '').trim();
    if (!value) return true;
    if (/^#/.test(value)) return true;
    if (/^(?:post-toc|相册-|album-)/i.test(value)) return true;
    return false;
}

function stripQuotes(value: string): string {
    const text = value.trim();
    if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
        return text.slice(1, -1).replace(/\\(["'\\])/g, '$1');
    }
    return text;
}

function splitInlineList(body: string): string[] {
    const out: string[] = [];
    let current = '';
    let quote: string | null = null;
    for (const ch of body) {
        if (quote) {
            if (ch === quote) quote = null;
            else current += ch;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (ch === ',') {
            out.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    out.push(current.trim());
    return out.filter(Boolean);
}

/** 解析 `[a, b]` 或 `- a` 两种 YAML 列表写法（只关心这三类标量）。 */
function parseListValue(raw: string, following: string[]): { values: string[]; consumed: number } {
    const inline = raw.trim();
    if (inline.startsWith('[')) {
        const end = inline.lastIndexOf(']');
        const body = end > 0 ? inline.slice(1, end) : inline.slice(1);
        return { values: splitInlineList(body), consumed: 0 };
    }
    if (inline) {
        return { values: [stripQuotes(inline)].filter(Boolean), consumed: 0 };
    }
    const values: string[] = [];
    let consumed = 0;
    for (const line of following) {
        const match = /^\s*-\s+(.*)$/.exec(line);
        if (!match) break;
        values.push(stripQuotes(match[1]));
        consumed += 1;
    }
    return { values: values.filter(Boolean), consumed };
}

/** 取一篇 markdown 的 frontmatter 列表（没有 frontmatter 返回空）。 */
export function parseFrontmatterLists(markdown: string): BlogMetaLists {
    const out: BlogMetaLists = { tags: [], places: [], albums: [] };
    const text = String(markdown ?? '');
    const normalized = text.replace(/^\uFEFF/, '');
    if (!normalized.startsWith('---')) return out;
    const end = normalized.indexOf('\n---', 3);
    if (end < 0) return out;
    const lines = normalized.slice(3, end).split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
        const match = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(lines[i]);
        if (!match) continue;
        const key = match[1].toLowerCase();
        if (!(FRONTMATTER_KEYS as readonly string[]).includes(key)) continue;
        const { values, consumed } = parseListValue(match[2], lines.slice(i + 1));
        (out as unknown as Record<string, string[]>)[key] = values;
        i += consumed;
    }
    return out;
}

/** 汇总多篇文章 → 按频次降序、同频按字典序的候选值（内部标记已过滤）。 */
export function collectBlogMeta(documents: string[]): BlogMetaCounts {
    const counters: Record<(typeof FRONTMATTER_KEYS)[number], Map<string, number>> = {
        tags: new Map(),
        places: new Map(),
        albums: new Map()
    };
    for (const document of documents) {
        const lists = parseFrontmatterLists(document);
        for (const key of FRONTMATTER_KEYS) {
            for (const value of lists[key]) {
                const clean = String(value ?? '').trim();
                if (!clean) continue;
                if (key === 'tags' && isInternalTag(clean)) continue;
                counters[key].set(clean, (counters[key].get(clean) ?? 0) + 1);
            }
        }
    }
    const rank = (map: Map<string, number>) =>
        [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).map(([value]) => value);
    return { tags: rank(counters.tags), places: rank(counters.places), albums: rank(counters.albums) };
}

/** 建议下拉的过滤：大小写不敏感包含匹配，最多返回 limit 条。 */
export function filterSuggestions(values: string[], query: string, limit = 8): string[] {
    const needle = String(query ?? '').trim().toLowerCase();
    const pool = needle ? values.filter((value) => value.toLowerCase().includes(needle)) : values;
    return pool.slice(0, Math.max(1, limit));
}

/** 把逗号/顿号分隔的输入拆成去重列表（保留原始大小写）。 */
export function splitValues(text: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of String(text ?? '').split(/[,，、]/)) {
        const value = raw.trim();
        if (!value) continue;
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
    }
    return out;
}
