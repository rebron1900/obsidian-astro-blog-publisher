import { describe, expect, it } from 'vitest';
import {
    buildPreviewModel,
    chunkGalleryPreviewRows,
    collectPreviewBlocks,
    photoMetaText,
    reelCounterText,
    shouldShowPhotosMore,
    type PhotosPreviewModel,
    type PreviewContext
} from '../src/preview';
import { renderPreviewModel } from '../src/preview-dom';
import { parseShortcodeBlock, serializeGallery } from '../src/shortcodes';
import { findAll, installDomStub, type StubNode } from './helpers/dom-stub';

function photo(i: number, extra: Record<string, unknown> = {}) {
    return {
        id: `ph${i}`,
        albumIds: ['a1'],
        albumSlugs: ['jieqi'],
        title: `照片 ${i}`,
        width: i % 2 === 0 ? 3000 : 4000,
        height: i % 2 === 0 ? 4000 : 3000,
        thumbUrl: `https://photos.996288.xyz/${i}/thumb.webp`,
        originalUrl: `https://photos.996288.xyz/${i}/orig.jpg`,
        visibility: 'public',
        ...extra
    };
}

const context: PreviewContext = {
    cards: [],
    photoData: {
        manifest: {
            albums: [{ id: 'a1', slug: 'jieqi', title: '节气' }],
            photos: Array.from({ length: 20 }, (_, k) =>
                photo(k + 1, k === 0 ? { dateTaken: '2025-05-01T08:00:00.000Z', exif: { focalLength: '35mm', fNumber: 1.4 } } : { dateTaken: null })
            )
        },
        ratings: {},
        ratingsAvailable: true
    }
};

function rootEl(): HTMLElement & StubNode {
    return document.createElement('div') as unknown as HTMLElement & StubNode;
}

describe('0.1.9 photos 预览：静态胶片横卷卡 + 卡外 figcaption', () => {
    it('判断「查看全部」：仅动态筛选未展示完时出现', () => {
        const partial = buildPreviewModel(parseShortcodeBlock('photos', 'album: "jieqi"\nlimit: 5')!, context) as PhotosPreviewModel;
        expect(partial.photos).toHaveLength(5);
        expect(partial.total).toBe(20);
        expect(shouldShowPhotosMore(partial)).toBe(true);

        const allShown = buildPreviewModel(parseShortcodeBlock('photos', 'album: "jieqi"\nlimit: 30')!, context) as PhotosPreviewModel;
        expect(allShown.total).toBe(20);
        expect(shouldShowPhotosMore(allShown)).toBe(false);

        const locked = buildPreviewModel(parseShortcodeBlock('photos', 'ids: ["ph1", "ph2"]')!, context) as PhotosPreviewModel;
        expect(locked.locked).toBe(true);
        expect(shouldShowPhotosMore(locked)).toBe(false);
    });

    it('信息条只取真实 EXIF/日期，缺失时不编造；计数排在 EXIF 后', () => {
        expect(photoMetaText({ dateTaken: '2025-05-01T08:00:00Z', focalLength: '35mm', fNumber: 1.4 })).toBe('05-01 · 35mm · f/1.4');
        expect(photoMetaText({ dateTaken: null })).toBe('');
        expect(reelCounterText(0, 5, true)).toBe(' · 01 / 05');
        expect(reelCounterText(0, 5, false)).toBe('01 / 05');
    });

    it('DOM 结构：无顶部徽章栏与 4:3 宫格；卡片内含舞台/信息条/缩略图；figcaption 在卡片框外底部', () => {
        const restore = installDomStub();
        try {
            const model = buildPreviewModel(
                parseShortcodeBlock('photos', 'album: "jieqi"\nlimit: 5\ncaption: "五一川西相册介绍"')!,
                context
            ) as PhotosPreviewModel;
            const container = rootEl();
            renderPreviewModel(model, container, { onEdit: () => undefined });

            expect(container.getAttribute('data-preview-type')).toBe('photos');
            expect(findAll(container, 'abp-photos-head')).toHaveLength(0);
            expect(findAll(container, 'abp-photo-grid')).toHaveLength(0);

            const figures = findAll(container, 'abp-photos-figure');
            expect(figures).toHaveLength(1);
            const figure = figures[0];
            const cards = findAll(figure, 'abp-photos-card');
            expect(cards).toHaveLength(1);
            const card = cards[0];

            // figcaption 是外层 figure 的子元素，且紧跟在卡片 div 后面，不在卡片 div 内
            expect(figure.children).toHaveLength(2);
            expect(figure.children[0]).toBe(card);
            expect(figure.children[1].tagName).toBe('FIGCAPTION');
            expect(figure.children[1].classList.contains('abp-photos-caption')).toBe(true);
            expect(figure.children[1].textContent).toBe('五一川西相册介绍');
            expect(findAll(card, 'abp-photos-caption')).toHaveLength(0);
            expect(findAll(container, 'abp-photos-caption')).toHaveLength(1);

            expect(findAll(card, 'abp-reel-stage')).toHaveLength(1);
            expect(findAll(card, 'abp-reel-main')).toHaveLength(1);
            expect(findAll(card, 'abp-reel-bar')).toHaveLength(1);
            expect(findAll(card, 'abp-reel-thumb')).toHaveLength(5);
            // 每张缩略图按钮容器内只有一张 img（透明底自适应宽度，不露黑边）
            for (const thumb of findAll(card, 'abp-reel-thumb')) {
                expect(thumb.children).toHaveLength(1);
                expect(thumb.children[0].tagName).toBe('IMG');
            }
            expect(findAll(card, 'abp-reel-more')).toHaveLength(1);
            expect(findAll(card, 'abp-reel-more')[0].tagName).not.toBe('A');
            // 信息条：标题在左，右侧 EXIF + 计数（计数在 EXIF 后）
            const bar = findAll(card, 'abp-reel-bar')[0];
            expect(findAll(bar, 'abp-reel-title')[0].textContent).toBe('照片 1');
            expect(findAll(bar, 'abp-reel-headline')[0].textContent).toBe('05-01 · 35mm · f/1.4');
            expect(findAll(bar, 'abp-reel-count')[0].textContent).toBe(' · 01 / 05');
        } finally {
            restore();
        }
    });

    it('静态预览无切图交互（点缩略图不切主图），但原生「编辑」按钮保留且可点击', () => {
        const restore = installDomStub();
        try {
            let edited = 0;
            const model = buildPreviewModel(parseShortcodeBlock('photos', 'album: "jieqi"\nlimit: 3')!, context) as PhotosPreviewModel;
            const container = rootEl();
            renderPreviewModel(model, container, { onEdit: () => { edited += 1; } });

            const mainImg = findAll(container, 'abp-reel-main')[0] as unknown as { src: string };
            const initialSrc = mainImg.src;
            const secondThumb = findAll(container, 'abp-reel-thumb')[1];
            secondThumb.dispatch('click');
            expect(mainImg.src).toBe(initialSrc);
            expect(findAll(container, 'abp-reel-thumb')[1].classList.contains('is-active')).toBe(false);
            expect(findAll(container, 'abp-reel-thumb')[0].classList.contains('is-active')).toBe(true);

            const editBtns = findAll(container, 'abp-preview-edit-btn');
            expect(editBtns).toHaveLength(1);
            editBtns[0].dispatch('click');
            expect(edited).toBe(1);
        } finally {
            restore();
        }
    });

    it('gallery 预览：等高行切分（防孤图）+ 斜体行图注放在图组外底部', () => {
        expect(chunkGalleryPreviewRows([1, 2, 3, 4])).toEqual([[1, 2], [3, 4]]);
        expect(chunkGalleryPreviewRows([1, 2, 3, 4, 5, 6, 7])).toEqual([[1, 2, 3], [4, 5], [6, 7]]);

        const restore = installDomStub();
        try {
            const md = serializeGallery([
                { src: 'https://photos.996288.xyz/1/a.webp', alt: 'A' },
                { src: 'https://photos.996288.xyz/2/b.webp', alt: 'B' },
                { src: 'https://photos.996288.xyz/3/c.webp', alt: 'C' },
                { src: 'https://photos.996288.xyz/4/d.webp', alt: 'D' }
            ], '多图图注介绍');
            const blocks = collectPreviewBlocks(md, context);
            expect(blocks).toHaveLength(1);
            expect(blocks[0].model).toMatchObject({ type: 'gallery', caption: '多图图注介绍' });

            const container = rootEl();
            renderPreviewModel(blocks[0].model, container);
            const figure = findAll(container, 'abp-gallery-figure')[0];
            expect(findAll(figure, 'abp-gallery-row')).toHaveLength(2);
            expect(figure.children[0].classList.contains('abp-gallery')).toBe(true);
            expect(figure.children[1].tagName).toBe('FIGCAPTION');
        } finally {
            restore();
        }
    });

    it('photos 的 caption 参数优先于代码块后斜体行', () => {
        const md = '```photos\nalbum: "jieqi"\nlimit: 2\ncaption: "参数介绍"\n```\n\n*斜体介绍*';
        const blocks = collectPreviewBlocks(md, context);
        expect(blocks[0].model).toMatchObject({ type: 'photos', caption: '参数介绍' });
        const noParam = collectPreviewBlocks('```photos\nalbum: "jieqi"\nlimit: 2\n```\n\n*斜体介绍*', context);
        expect(noParam[0].model).toMatchObject({ type: 'photos', caption: '斜体介绍' });
    });
});
