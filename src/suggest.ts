import { EditorSuggest, type Editor, type EditorPosition, type EditorSuggestContext, type EditorSuggestTriggerInfo, type TFile } from 'obsidian';
import type AstroBlogPublisherPlugin from './main';

export interface ShortcodeSuggestion {
    label: string;
    detail: string;
    keywords: string;
    insert?: string;
    action?: 'card-picker' | 'photos-picker';
}

export const SHORTCODE_SUGGESTIONS: ShortcodeSuggestion[] = [
    { label: 'gallery', detail: '随文静态多图', keywords: 'gallery 图片 多图', insert: '```gallery\nhttps://cdn.1900.live/替换为图片地址-1.jpg | 图片说明一\nhttps://cdn.1900.live/替换为图片地址-2.jpg | 图片说明二\n```' },
    { label: 'photos', detail: '动态/锁定相册', keywords: 'photos 相册 照片', action: 'photos-picker' },
    { label: 'card', detail: '8 类时间线卡片', keywords: 'card 卡片 时间线', action: 'card-picker' },
    { label: 'bookmark', detail: '静态书签卡', keywords: 'bookmark 书签 链接', insert: '```bookmark\nurl: "https://example.com"\ntitle: "链接标题"\ndescription: "链接描述"\n```' },
    { label: 'embed', detail: '白名单嵌入', keywords: 'embed iframe 视频', insert: '```embed\nsrc: "https://player.bilibili.com/player.html?bvid=BV..."\ntitle: "嵌入视频"\n```' },
    { label: 'video', detail: '视频块', keywords: 'video 视频 mp4', insert: '```video\nsrc: "https://s3.996288.xyz/替换为视频地址.mp4"\nposter: "https://s3.996288.xyz/替换为封面.jpg"\n```' },
    { label: 'info callout', detail: '提示块', keywords: 'info callout 提示', insert: '> [!info] 提示\n> 在这里写提示内容。' },
    { label: 'faq callout', detail: '折叠块', keywords: 'faq callout 折叠', insert: '> [!faq]- 折叠标题\n> 折叠内容。' },
    { label: 'image', detail: '单图/图注', keywords: 'image 图片 图注', insert: '![图片说明](https://cdn.1900.live/替换为图片地址.jpg "可选图注")\n\n*可选图注*' },
    { label: 'image wide', detail: '宽图/图注', keywords: 'image wide 宽图 图注', insert: '![宽图说明](https://cdn.1900.live/替换为宽图地址.jpg) <!-- wide -->\n\n*可选图注*' }
];

/** 输入 `/` 后的可选快捷提示；命令面板与右键菜单仍是主入口。 */
export class ShortcodeSuggest extends EditorSuggest<ShortcodeSuggestion> {
    constructor(private readonly plugin: AstroBlogPublisherPlugin) {
        super(plugin.app);
        this.limit = 9;
    }

    onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
        const line = editor.getLine(cursor.line).slice(0, cursor.ch);
        const match = line.match(/(?:^|\s)\/([a-z-]*)$/i);
        if (!match) return null;
        return {
            start: { line: cursor.line, ch: cursor.ch - match[0].length + (match[0].startsWith(' ') ? 1 : 0) },
            end: cursor,
            query: match[1].toLowerCase()
        };
    }

    getSuggestions(context: EditorSuggestContext): ShortcodeSuggestion[] {
        const query = context.query.toLowerCase().trim();
        return SHORTCODE_SUGGESTIONS.filter((item) => !query || item.label.toLowerCase().includes(query) || item.keywords.toLowerCase().includes(query));
    }

    renderSuggestion(item: ShortcodeSuggestion, el: HTMLElement): void {
        el.createDiv({ text: item.label, cls: 'abp-suggest-label' });
        el.createDiv({ text: item.detail, cls: 'abp-suggest-detail' });
    }

    selectSuggestion(item: ShortcodeSuggestion, _evt: MouseEvent | KeyboardEvent): void {
        const context = this.context;
        if (!context) return;
        this.close();
        if (item.action === 'card-picker') {
            this.plugin.openCardPicker();
            return;
        }
        if (item.action === 'photos-picker') {
            this.plugin.openPhotosPicker();
            return;
        }
        if (item.insert) {
            context.editor.replaceRange(item.insert, context.start, context.end);
        }
    }
}
