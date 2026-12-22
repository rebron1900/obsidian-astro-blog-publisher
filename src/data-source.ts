/**
 * 数据源：本机文件优先，其次远程；失败保留旧缓存并给出可读提示，绝不崩溃。
 */
import { parseCachedJson, readCachedText, type TextCache } from './cache';
import type { PickerDataResult } from './types';

export interface HttpResult {
    status: number;
    text: string;
}

export type HttpGet = (url: string, timeoutMs: number, headers?: Record<string, string>) => Promise<HttpResult>;
export type LocalTextReader = (path: string) => Promise<string | null>;

export interface LoadJsonOptions<T> {
    url?: string;
    localPath?: string;
    cache: TextCache;
    cachePath: string;
    http: HttpGet;
    local: LocalTextReader;
    parse: (raw: unknown) => T;
    timeoutMs?: number;
    headers?: Record<string, string>;
}

function nonEmpty(value: string | undefined | null): string {
    return String(value ?? '').trim();
}

/**
 * 依次尝试本机文件 → 远程 → 本地缓存。
 * - 本机解析成功直接返回（不额外联网）
 * - 远程成功会写缓存；远程失败时读旧缓存并标记 stale
 * - 全部失败返回 data=null + 错误提示，调用方展示空态
 */
export async function loadJsonWithFallback<T>(options: LoadJsonOptions<T>): Promise<PickerDataResult<T>> {
    const { url, localPath, cache, cachePath, http, local, parse } = options;
    const timeoutMs = options.timeoutMs ?? 15000;
    let lastError = '';
    const localValue = nonEmpty(localPath);
    if (localValue) {
        try {
            const text = await local(localValue);
            if (text && text.trim()) {
                const parsed = parse(JSON.parse(text));
                return { data: parsed, source: 'local', stale: false };
            }
            lastError = `本机文件为空：${localValue}`;
        } catch (error) {
            lastError = `本机文件读取失败：${error instanceof Error ? error.message : String(error)}`;
        }
    }
    const remote = nonEmpty(url);
    if (remote) {
        try {
            const response = await http(remote, timeoutMs, options.headers);
            if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
            const parsed = parse(JSON.parse(response.text));
            try {
                await cache.write(cachePath, response.text);
            } catch {
                // 缓存写失败不影响本次数据使用
            }
            return { data: parsed, source: 'remote', stale: false, error: localValue ? lastError || undefined : undefined };
        } catch (error) {
            lastError = `${lastError ? `${lastError}；` : ''}远程拉取失败：${error instanceof Error ? error.message : String(error)}`;
        }
    }
    const cached = await readCachedText(cache, cachePath);
    const cachedData = parseCachedJson<unknown>(cached.text);
    if (cachedData) {
        try {
            return { data: parse(cachedData), source: 'cache', stale: true, error: lastError || '使用本地缓存' };
        } catch (error) {
            lastError = `${lastError ? `${lastError}；` : ''}缓存解析失败：${error instanceof Error ? error.message : String(error)}`;
        }
    }
    return { data: null, source: 'none', stale: false, error: lastError || '没有可用的数据源（请配置远程 URL 或本机文件）' };
}

/** 照片数据组合：manifest 与 ratings 独立降级；ratings 失败不阻断相册选择。 */
export interface PhotoSources {
    manifestUrl: string;
    ratingsUrl: string;
    cache: TextCache;
    manifestCachePath: string;
    ratingsCachePath: string;
    http: HttpGet;
    local?: LocalTextReader;
    timeoutMs?: number;
}
