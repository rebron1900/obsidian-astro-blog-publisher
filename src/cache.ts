/** JSON 文本缓存读写抽象（Obsidian adapter / Node fs / 测试内存实现共用）。 */
export interface TextCache {
    read(path: string): Promise<string | null>;
    write(path: string, content: string): Promise<void>;
}

export interface CachedText {
    text: string | null;
    path: string;
}

/** 读取缓存；文件不存在/损坏都返回 null，不抛错。 */
export async function readCachedText(cache: TextCache, path: string): Promise<CachedText> {
    try {
        const text = await cache.read(path);
        return { text: text && text.trim() ? text : null, path };
    } catch {
        return { text: null, path };
    }
}

/** 解析缓存 JSON；损坏视为没有缓存。 */
export function parseCachedJson<T>(text: string | null): T | null {
    if (!text) return null;
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' ? (parsed as T) : null;
    } catch {
        return null;
    }
}

/** 内存缓存（测试用）。 */
export class MemoryTextCache implements TextCache {
    private store = new Map<string, string>();
    constructor(initial: Record<string, string> = {}) {
        for (const [key, value] of Object.entries(initial)) this.store.set(key, value);
    }
    async read(path: string): Promise<string | null> {
        return this.store.get(path) ?? null;
    }
    async write(path: string, content: string): Promise<void> {
        this.store.set(path, content);
    }
    dump(): Record<string, string> {
        return Object.fromEntries(this.store.entries());
    }
}
