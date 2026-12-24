import { describe, expect, it } from 'vitest';
import { computeBlockReplacement, computeBlockWithCaptionReplacement } from '../src/block-replace';
import {
    findFencedBlocks,
    parseShortcodeBlock,
    serializeGallery,
    serializePhotos
} from '../src/shortcodes';
import { defaultPhotoFilters } from '../src/photos';
import { buildPhotosPickerOutput, resolveAlbumForDescription } from '../src/ui/photos-picker-logic';
import type { PhotoAlbum, PhotoItem } from '../src/types';

function bodyOf(fenceText: string): string {
    const blocks = findFencedBlocks(fenceText);
    expect(blocks).toHaveLength(1);
    return blocks[0].body;
}

describe('相册介绍序列化与解析（shortcodes）', () => {
    it('动态 photos 写入双引号 caption，含中文冒号/井号/引号可无损往返解析', () => {
        const text = serializePhotos({
            album: 'leiduomanying',
            limit: 12,
            caption: '2025 年五一：川西的「雪山 #露营」 "印象"'
        });
        expect(text).toContain('caption: "2025 年五一：川西的「雪山 #露营」 \\"印象\\""');
        const parsed = parseShortcodeBlock('photos', bodyOf(text));
        expect(parsed?.lang).toBe('photos');
        if (parsed?.lang === 'photos') {
            expect(parsed.params.album).toBe('leiduomanying');
            expect(parsed.params.caption).toBe('2025 年五一：川西的「雪山 #露营」 "印象"');
        }
    });

    it('锁定 ids 模式同样保留 caption，换行压成单行', () => {
        const text = serializePhotos({ caption: '第一段\n第二段  介绍' }, ['ph_1', 'ph_2']);
        const parsed = parseShortcodeBlock('photos', bodyOf(text));
        expect(parsed).toMatchObject({ lang: 'photos', locked: true, params: { ids: ['ph_1', 'ph_2'], caption: '第一段 第二段 介绍' } });
        expect(text).not.toContain('limit:');
    });

    it('caption 超长（>500 字）抛错拒绝输出；空 caption 不写行', () => {
        expect(() => serializePhotos({ caption: '字'.repeat(501) })).toThrow(/500/);
        expect(serializePhotos({ album: 'a', caption: '  ' })).toBe(serializePhotos({ album: 'a' }));
    });

    it('gallery 介绍写为块后斜体行，内部星号转义不破坏斜体闭合', () => {
        const text = serializeGallery(
            [{ src: 'https://example.com/a.jpg', alt: '图A' }],
            '周末露营 *夜晚* 的星空'
        );
        expect(text.endsWith('```\n\n*周末露营 \\*夜晚\\* 的星空*')).toBe(true);
        expect(serializeGallery([{ src: 'https://example.com/a.jpg' }])).not.toContain('*');
    });
});

describe('选择器输出（buildPhotosPickerOutput）带介绍', () => {
    const filters = { ...defaultPhotoFilters(), album: 'chuanxi' };
    const photos: PhotoItem[] = [
        { id: 'p1', albumIds: ['a1'], albumSlugs: ['chuanxi'], title: '一', originalUrl: 'https://c.example/1.jpg', thumbUrl: 'https://c.example/1t.jpg' },
        { id: 'p2', albumIds: ['a1'], albumSlugs: ['chuanxi'], title: '二', originalUrl: 'https://c.example/2.jpg', thumbUrl: 'https://c.example/2t.jpg' }
    ];

    it('相册模式动态与锁定、照片模式单图与 Gallery 四种形态都携带介绍', () => {
        const dynamic = buildPhotosPickerOutput({ mode: 'album', filters, limit: 12, sortOrder: 'newest', allPhotos: photos, selectedIds: [], caption: '川西之行' });
        expect(bodyOf(dynamic)).toContain('album: "chuanxi"');
        expect(bodyOf(dynamic)).toContain('caption: "川西之行"');

        const locked = buildPhotosPickerOutput({ mode: 'album', filters, limit: 12, sortOrder: 'newest', allPhotos: photos, selectedIds: ['p1', 'p2'], caption: '锁定介绍' });
        const parsedLocked = parseShortcodeBlock('photos', bodyOf(locked));
        expect(parsedLocked && parsedLocked.lang === 'photos' && parsedLocked.params.caption).toBe('锁定介绍');

        const gallery = buildPhotosPickerOutput({ mode: 'photo', filters, limit: 12, sortOrder: 'newest', allPhotos: photos, selectedIds: ['p1', 'p2'], caption: '普通多图介绍' });
        expect(gallery).toContain('```gallery');
        expect(gallery.endsWith('*普通多图介绍*')).toBe(true);

        const single = buildPhotosPickerOutput({ mode: 'photo', filters, limit: 12, sortOrder: 'newest', allPhotos: photos, selectedIds: ['p1'], caption: '单图图注' });
        expect(single.startsWith('![')).toBe(true);
        expect(single.endsWith('*单图图注*')).toBe(true);
    });

    it('resolveAlbumForDescription：优先筛选相册，其次已选照片最集中的相册', () => {
        const albums: PhotoAlbum[] = [
            { id: 'a1', slug: 'chuanxi', title: '川西', description: '雪山与溪谷' },
            { id: 'a2', slug: 'haibin', title: '海滨', description: '海边日落' }
        ];
        const byFilter = resolveAlbumForDescription(albums, { ...defaultPhotoFilters(), album: 'haibin' }, photos);
        expect(byFilter?.title).toBe('海滨');
        const byPhotos = resolveAlbumForDescription(albums, defaultPhotoFilters(), photos);
        expect(byPhotos?.slug).toBe('chuanxi');
        expect(resolveAlbumForDescription(albums, defaultPhotoFilters(), [])).toBeNull();
    });
});

describe('编辑块替换范围（含旧斜体图注防重复）', () => {
    it('紧邻斜体行或隔一空行的斜体行纳入替换范围并回填介绍', () => {
        const text = '前文\n```gallery\nhttps://a.jpg\n```\n*旧介绍*\n后文';
        const r = computeBlockWithCaptionReplacement({ lineStart: 1, lineEnd: 3, text }, 'gallery');
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.to.line).toBe(4);
            expect(r.existingCaption).toBe('旧介绍');
        }

        const spaced = '前文\n```gallery\nhttps://a.jpg\n```\n\n*隔一行介绍*\n后文';
        const r2 = computeBlockWithCaptionReplacement({ lineStart: 1, lineEnd: 3, text: spaced }, 'gallery');
        expect(r2.ok && r2.to.line).toBe(5);
        expect(r2.ok && r2.existingCaption).toBe('隔一行介绍');
    });

    it('普通正文段落、粗体行与后续其它段落绝不被误并入替换范围', () => {
        for (const tail of ['普通正文介绍句', '**加粗文字**', '*斜体*后面还有字', '']) {
            const text = `正文开头\n\`\`\`photos\nlimit: 4\n\`\`\`\n${tail}\n再后面`;
            const base = computeBlockReplacement({ lineStart: 1, lineEnd: 3, text }, 'photos');
            const withCap = computeBlockWithCaptionReplacement({ lineStart: 1, lineEnd: 3, text }, 'photos');
            expect(withCap.ok && withCap.to).toEqual(base.ok && base.to);
            if (withCap.ok) expect(withCap.existingCaption).toBeUndefined();
        }
    });
});
