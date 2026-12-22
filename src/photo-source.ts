import { loadJsonWithFallback, type HttpGet, type LocalTextReader } from './data-source';
import { normalizePhotoManifest, normalizeRatings } from './photos';
import { isSecureTokenEndpoint } from './security';
import type { PhotoData, PhotoManifest, PhotoRatings, PickerDataResult } from './types';
import type { TextCache } from './cache';

export interface PhotoSourceOptions {
    photoApiBase: string;
    /**
     * 免令牌的公开照片快照地址（仓库 src/data/photos.json 的 raw 地址）。
     * 主清单需要 X-Sync-Token 且没有令牌、或主清单不可用时启用，形状与 /public-manifest 一致。
     */
    manifestFallbackUrl?: string;
    cache: TextCache;
    manifestCachePath: string;
    ratingsCachePath: string;
    http: HttpGet;
    local?: LocalTextReader;
    timeoutMs?: number;
    /** 从 Vault 外本机文件读到的只读清单令牌；只放在请求头，不落盘、不写 data.json */
    syncToken?: string;
}

export type LoadedPhotoData = PhotoData & { source: string; stale: boolean; usedFallback: boolean };

function joinUrl(base: string, path: string): string {
    const clean = String(base ?? '').trim().replace(/\/+$/, '');
    return clean ? `${clean}/${path.replace(/^\/+/, '')}` : '';
}

/** 只用于提示文案的简短来源名，不打印令牌或完整私有路径。 */
export function sourceLabel(url: string): string {
    const text = String(url ?? '').trim();
    if (!text) return '';
    const match = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]+)([^?#]*)/i.exec(text);
    if (!match) return text;
    return `${match[1]}${match[2] || '/'}`;
}

/** 同时拉公开清单与评分；评分失败降级为无评分筛选并提示。 */
export async function loadPhotoData(options: PhotoSourceOptions): Promise<LoadedPhotoData> {
    const primaryUrl = joinUrl(options.photoApiBase, 'public-manifest');
    const fallbackUrl = String(options.manifestFallbackUrl ?? '').trim();
    // 只读令牌只允许发往 https（或显式本机回环 http）；否则不带令牌请求。
    const tokenAllowed = Boolean(options.syncToken) && isSecureTokenEndpoint(options.photoApiBase);
    const tokenDropped = Boolean(options.syncToken) && !tokenAllowed;

    let manifestResult: PickerDataResult<PhotoManifest> = await loadJsonWithFallback<PhotoManifest>({
        url: primaryUrl,
        cache: options.cache,
        cachePath: options.manifestCachePath,
        http: options.http,
        local: options.local ?? (async () => null),
        parse: (raw) => normalizePhotoManifest(raw),
        timeoutMs: options.timeoutMs,
        headers: tokenAllowed ? { 'X-Sync-Token': options.syncToken as string } : undefined
    });

    // 主清单不是最新（需令牌 401 / 网络失败 / 只用到了旧缓存）时，回落到免令牌公开快照。
    let usedFallback = false;
    let fallbackError = '';
    if (manifestResult.source !== 'remote' && fallbackUrl && fallbackUrl !== primaryUrl) {
        const fallbackResult = await loadJsonWithFallback<PhotoManifest>({
            url: fallbackUrl,
            cache: options.cache,
            cachePath: options.manifestCachePath,
            http: options.http,
            local: async () => null,
            parse: (raw) => normalizePhotoManifest(raw),
            timeoutMs: options.timeoutMs
        });
        if (fallbackResult.data && (fallbackResult.source === 'remote' || !manifestResult.data)) {
            manifestResult = { ...fallbackResult, error: manifestResult.error };
            usedFallback = true;
        } else if (fallbackResult.error) {
            fallbackError = fallbackResult.error;
        }
    }

    const ratingsResult: PickerDataResult<PhotoRatings> = await loadJsonWithFallback<PhotoRatings>({
        url: joinUrl(options.photoApiBase, 'ratings'),
        cache: options.cache,
        cachePath: options.ratingsCachePath,
        http: options.http,
        local: async () => null,
        parse: (raw) => normalizeRatings(raw),
        timeoutMs: options.timeoutMs
    });

    const warnings: string[] = [];
    if (tokenDropped) {
        warnings.push('清单地址不是 https（且非本机回环），已不携带只读令牌');
    }
    if (usedFallback) {
        const primaryError = manifestResult.error || '';
        const reason = /401/.test(primaryError) ? '实时清单需只读令牌（401）' : '实时清单暂不可用';
        warnings.push(`${reason}，已用公开快照 ${sourceLabel(fallbackUrl)}（随站点构建更新）`);
    } else if (manifestResult.error) {
        warnings.push(manifestResult.error);
        if (!options.syncToken && manifestResult.error.includes('401')) {
            warnings.push('公开清单返回 401：请把 PHOTOS_SYNC_TOKEN 放在 Vault 外的本机令牌文件里（默认 ~/.astro-blog-publisher.json），不要写入 data.json。');
        }
    }
    if (fallbackError && !usedFallback) warnings.push(`公开快照不可用：${fallbackError}`);
    if (ratingsResult.error) warnings.push(`评分不可用：${ratingsResult.error}`);

    return {
        manifest: manifestResult.data ?? { albums: [], photos: [] },
        ratings: ratingsResult.data ?? {},
        ratingsAvailable: Boolean(ratingsResult.data && Object.keys(ratingsResult.data).length > 0),
        warning: warnings.join('；') || undefined,
        source: usedFallback ? 'remote-fallback' : manifestResult.source,
        stale: manifestResult.stale || ratingsResult.stale,
        usedFallback
    };
}
