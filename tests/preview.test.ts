import { describe, expect, it } from 'vitest';
import { buildPreviewModel, findMarkdownImages, isCursorInsideBlock, previewableBlocks } from '../src/preview';
import { findFencedBlocks, parseShortcodeBlock, serializeGallery, serializePhotos } from '../src/shortcodes';
import type { PreviewContext } from '../src/preview';

const context: PreviewContext = {
    cards: [
        {
            kind: 'post',
            id: 'hello',
            title: '文章标题',
            snippet: '摘要',
            date: '2026-12-20T00:00:00.000Z',
            thumb: 'https://cdn.1900.live/a.jpg',
            url: '/hello/'
        }
    ],
    photoData: {
        manifest: {
            albums: [{ id: 'a1', slug: 'jieqi', title: '节气' }],
            photos: [
                {
                    id: 'ph1',
                    albumIds: ['a1'],
                    albumSlugs: ['jieqi'],
                    title: '照片一',
                    width: 4000,
                    height: 3000,
                    dateTaken: '2025-01-05T08:00:00.000Z',
                    thumbUrl: 'https://photos.996288.xyz/1/thumb.webp',
                    originalUrl: 'https://photos.996288.xyz/1/orig.jpg',
                    tags: ['雪山'],
                    visibility: 'public'
                }
            ]
        },
        ratings: {},
        ratingsAvailable: false
    }
};

describe('Live Preview 描述与光标行为', () => {
    it('card 命中缓存时还原轮廓，缺失时用 fallback', () => {
        const hit = buildPreviewModel(parseShortcodeBlock('card', 'kind: "post"\nid: "hello"')!, context);
        expect(hit).toMatchObject({ type: 'card', title: '文章标题', missing: false, thumb: 'https://cdn.1900.live/a.jpg' });
        const missing = buildPreviewModel(parseShortcodeBlock('card', 'kind: "post"\nid: "missing"\nfallback: "降级提示"')!, context);
        expect(missing).toMatchObject({ type: 'card', missing: true, fallback: '降级提示' });
    });

    it('photos 动态筛选/锁定 ids 与评分降级提示', () => {
        const dynamic = buildPreviewModel(parseShortcodeBlock('photos', 'album: "jieqi"\nlimit: 6')!, context);
        expect(dynamic).toMatchObject({ type: 'photos', total: 1, locked: false, ratingsAvailable: false });
        const locked = buildPreviewModel(parseShortcodeBlock('photos', 'ids: ["ph1", "missing"]')!, context);
        expect(locked).toMatchObject({ type: 'photos', total: 1, locked: true });
    });

    it('gallery/bookmark/embed/video 生成对应模型', () => {
        expect(buildPreviewModel(parseShortcodeBlock('gallery', 'https://cdn.1900.live/a.jpg | A')!, context).type).toBe('gallery');
        expect(buildPreviewModel(parseShortcodeBlock('bookmark', 'url: "https://example.com"\ntitle: "T"')!, context)).toMatchObject({ type: 'bookmark', url: 'https://example.com' });
        expect(buildPreviewModel(parseShortcodeBlock('embed', 'src: "https://player.bilibili.com/x"')!, context)).toMatchObject({ type: 'embed' });
        expect(buildPreviewModel(parseShortcodeBlock('video', 'src: "https://cdn.1900.live/v.mp4"')!, context)).toMatchObject({ type: 'video' });
    });

    it('光标在块内时退回源码；移出后预览', () => {
        const text = `前言\n\n${serializeGallery([{ src: 'https://cdn.1900.live/a.jpg', alt: 'A' }])}\n\n结尾`;
        const blocks = findFencedBlocks(text);
        expect(blocks).toHaveLength(1);
        const block = blocks[0];
        expect(isCursorInsideBlock(block, block.start + 2, block.start + 2)).toBe(true);
        expect(previewableBlocks(text, block.start + 2, block.start + 2)).toHaveLength(0);
        expect(previewableBlocks(text, 0, 0)).toHaveLength(1);
    });

    it('图片扫描跳过短代码块内部，并忽略不安全 URL', () => {
        const text = `![安全](https://photos.996288.xyz/a.webp)\n\n${serializePhotos({}, ['ph1'])}\n\n![坏](javascript:alert(1))`;
        const images = findMarkdownImages(text);
        expect(images[0].url).toBe('https://photos.996288.xyz/a.webp');
        expect(images[1].url.startsWith('javascript:')).toBe(true);
        const safeImages = images.filter((image) => !image.url.startsWith('javascript:'));
        expect(safeImages).toHaveLength(1);
    });

    it('任意 fenced 代码块内的图片语法不参与预览', () => {
        const text = '```text\n![代码里的图](https://cdn.1900.live/a.jpg)\n```\n\n![正文图](https://cdn.1900.live/b.jpg)';
        expect(findMarkdownImages(text).map((image) => image.url)).toEqual(['https://cdn.1900.live/b.jpg']);
    });
});
