import { describe, expect, it } from 'vitest';
// 只读导入一期解析器，验证插件产出的每种短代码都能被 blog-sync 100% 解析
import { renderObsidianBody } from '../../astro-book-photos/scripts/lib/blog-sync.mjs';
import { sanitizeExternalUrl } from '../../astro-book-photos/src/lib/blog/safe-url';
import { sanitizeSafeUrl } from '../src/security';
import {
    serializeBookmark,
    serializeCard,
    serializeEmbed,
    serializeGallery,
    serializePhotos,
    serializeVideo
} from '../src/shortcodes';

function decode(value: string): string {
    return value
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

function attr(html: string, tag: string, name: string): string {
    const match = html.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`));
    return match ? decode(match[1]) : '';
}

describe('插件输出 ↔ blog-sync.mjs 契约对拍', () => {
    it('URL 白名单与一期 safe-url.ts 逐例一致', () => {
        const cases = ['https://cdn.1900.live/a.jpg', 'http://example.com/x', '//example.com/x', '/photos/?album=x', '#a', 'javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '', '  '];
        for (const value of cases) {
            expect(sanitizeSafeUrl(value), value).toBe(sanitizeExternalUrl(value));
        }
    });

    it('gallery 100% 可解析为 blog-gallery', () => {
        const html = renderObsidianBody(serializeGallery([{ src: 'https://cdn.1900.live/a.jpg', alt: '图一' }, { src: 'https://s3.996288.xyz/b.png' }]));
        expect(html).toContain('<blog-gallery');
        expect(JSON.parse(attr(html, 'blog-gallery', 'data-images'))).toEqual([
            { src: 'https://cdn.1900.live/a.jpg', alt: '图一' },
            { src: 'https://s3.996288.xyz/b.png', alt: '' }
        ]);
    });

    it('photos 动态筛选参数 100% 可解析', () => {
        const html = renderObsidianBody(
            serializePhotos({
                search: '雪山',
                album: 'jieqi',
                year: '2025',
                camera: 'SONY ILCE-7M4',
                lens: 'FE 24-70mm F2.8 GM II',
                focal: '24–35mm',
                rating: '5',
                tags: ['自然风光', '雪山'],
                tagMode: 'and',
                sort: 'oldest',
                limit: 9
            })
        );
        expect(html).toContain('<blog-photos');
        const params = JSON.parse(attr(html, 'blog-photos', 'data-params'));
        expect(params).toEqual({
            search: '雪山',
            album: 'jieqi',
            year: '2025',
            camera: 'SONY ILCE-7M4',
            lens: 'FE 24-70mm F2.8 GM II',
            focal: '24–35mm',
            rating: '5',
            tags: ['自然风光', '雪山'],
            tagMode: 'and',
            sort: 'oldest',
            limit: 9
        });
    });

    it('photos 锁定 ids 只输出 ids，可解析且不带筛选条件', () => {
        const html = renderObsidianBody(serializePhotos({}, ['ph_a', 'ph_b']));
        expect(JSON.parse(attr(html, 'blog-photos', 'data-params'))).toEqual({ ids: ['ph_a', 'ph_b'] });
    });

    it('card 8 类 kind 均可解析，含 fallback 与带冒号 id', () => {
        const kinds = ['post', 'memo', 'neodb', 'strava', 'reading', 'media', 'health', 'music'] as const;
        for (const kind of kinds) {
            const id = kind === 'reading' ? '2026-12-05:b93366faa' : `${kind}-id`;
            const html = renderObsidianBody(serializeCard({ kind, id, fallback: '备用：说明' }));
            expect(html).toContain(`<blog-card kind="${kind}" id="${id}" data-fallback="备用：说明"></blog-card>`);
        }
    });

    it('bookmark / embed / video 参数可解析且保留安全 URL', () => {
        const bookmark = renderObsidianBody(
            serializeBookmark({
                url: 'https://example.com/post',
                title: '标题: 带冒号',
                description: '描述 — 含 | 和 "引号"',
                author: '作者',
                publisher: '站点'
            })
        );
        expect(bookmark).toContain('<blog-bookmark');
        const fields = JSON.parse(attr(bookmark, 'blog-bookmark', 'data-fields'));
        expect(fields.url).toBe('https://example.com/post');
        expect(fields.title).toBe('标题: 带冒号');
        expect(fields.description).toContain('引号');

        const embed = renderObsidianBody(serializeEmbed({ src: 'https://player.bilibili.com/player.html?bvid=BV1x', title: '视频' }));
        expect(embed).toContain('<blog-embed src="https://player.bilibili.com/player.html?bvid=BV1x" title="视频"></blog-embed>');

        const video = renderObsidianBody(serializeVideo({ src: 'https://s3.996288.xyz/v.mp4', poster: 'https://s3.996288.xyz/p.jpg', width: 1280, height: 720 }));
        expect(video).toContain('<blog-video src="https://s3.996288.xyz/v.mp4" poster="https://s3.996288.xyz/p.jpg" width="1280" height="720"></blog-video>');
    });

    it('所有块输出没有未闭合围栏，且能被一期解析器正常渲染', () => {
        const text = [
            serializeGallery([{ src: 'https://cdn.1900.live/a.jpg', alt: 'A' }]),
            serializePhotos({ limit: 6 }),
            serializeCard({ kind: 'post', id: 'hello' }),
            serializeBookmark({ url: 'https://example.com', title: 'T' }),
            serializeEmbed({ src: 'https://player.bilibili.com/x' }),
            serializeVideo({ src: 'https://cdn.1900.live/v.mp4' })
        ].join('\n\n');
        const html = renderObsidianBody(text);
        expect(html).not.toContain('```');
        expect((html.match(/<blog-/g) || []).length).toBe(6);
    });

    it('不安全协议在序列化阶段被拒绝', () => {
        expect(() => serializeGallery([{ src: 'javascript:alert(1)' }])).toThrow();
        expect(() => serializeBookmark({ url: 'data:text/html,x' })).toThrow();
        expect(() => serializeEmbed({ src: 'vbscript:x' })).toThrow();
        expect(() => serializeVideo({ src: 'file:///etc/passwd' })).toThrow();
    });
});
