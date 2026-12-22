import { describe, expect, it } from 'vitest';
import { escapeAttr, escapeHtml, isSafeUrl, sanitizeMediaUrl, sanitizeSafeUrl } from '../src/security';

describe('URL 协议白名单与 XSS', () => {
    it('放行 http(s)、协议相对、站内相对与锚点', () => {
        expect(sanitizeSafeUrl('https://cdn.1900.live/a.jpg')).toBe('https://cdn.1900.live/a.jpg');
        expect(sanitizeSafeUrl('http://example.com')).toBe('http://example.com');
        expect(sanitizeSafeUrl('//example.com/x')).toBe('https://example.com/x');
        expect(sanitizeSafeUrl('/photos/?album=jieqi')).toBe('/photos/?album=jieqi');
        expect(sanitizeSafeUrl('#anchor')).toBe('#anchor');
        expect(isSafeUrl('https://s3.996288.xyz/x')).toBe(true);
    });

    it('拒绝 javascript/data/vbscript/file 及空值', () => {
        for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '', '   ']) {
            expect(sanitizeSafeUrl(bad), bad).toBe('');
        }
        expect(sanitizeMediaUrl('data:image/png;base64,abc')).toBe('');
    });

    it('HTML 文本与属性严格转义', () => {
        expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
        expect(escapeAttr('" onmouseover="x')).toBe('&quot; onmouseover=&quot;x');
    });
});
