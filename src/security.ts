/**
 * XSS / 协议安全：外部 URL 只放行 http(s)、站内相对路径和锚点；
 * 任何 javascript:/data:/vbscript:/file: 等协议一律拒绝。
 * 外部 HTML 文本渲染一律走 escapeHtml/escapeAttr，不拼未转义内容。
 */

export function sanitizeSafeUrl(raw: unknown): string {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (value.startsWith('/\\')) return '';
    if (value.startsWith('/') && !value.startsWith('//')) return value;
    if (value.startsWith('#')) return value;
    const candidate = value.startsWith('//') ? `https:${value}` : value;
    try {
        const url = new URL(candidate);
        if (url.protocol === 'http:' || url.protocol === 'https:') return candidate;
    } catch {
        return '';
    }
    return '';
}

export function isSafeUrl(raw: unknown): boolean {
    return sanitizeSafeUrl(raw) !== '';
}

export function escapeHtml(value: unknown): string {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** 属性值转义。 */
export function escapeAttr(value: unknown): string {
    return escapeHtml(value);
}

/** 只允许安全 URL 作为图片/媒体源；拒绝 data: 与可执行协议。 */
export function sanitizeMediaUrl(raw: unknown): string {
    return sanitizeSafeUrl(raw);
}

/**
 * 是否允许携带只读令牌：仅 https:，或显式本机回环的 http:（localhost / 127.0.0.1 / [::1]）。
 * 其余（含明文 http 远程地址、非法 URL）一律不发送 X-Sync-Token。
 */
export function isSecureTokenEndpoint(baseUrl: unknown): boolean {
    const value = String(baseUrl ?? '').trim();
    if (!value) return false;
    try {
        const url = new URL(value);
        if (url.protocol === 'https:') return true;
        if (url.protocol !== 'http:') return false;
        const host = url.hostname.toLowerCase();
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    } catch {
        return false;
    }
}

/** 安全设置元素属性（src/href），不安全时返回空串。 */
export function setSafeAttribute(el: HTMLElement, name: 'src' | 'href', raw: unknown): void {
    const safe = sanitizeSafeUrl(raw);
    if (safe) el.setAttribute(name, safe);
}
