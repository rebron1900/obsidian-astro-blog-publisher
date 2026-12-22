import { Modal, Notice, TFile, normalizePath, type App } from 'obsidian';
import type AstroBlogPublisherPlugin from '../main';
import { beijingParts, buildArticleTemplate } from '../templates';
import { button, clear, el, input, label, select } from './dom';

function safeFileName(title: string): string {
    const name = String(title || '未命名文章')
        .replace(/[\\/:*?"<>|#^\[\]]/g, (ch) => ({ '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜', '#': '＃', '^': '＾', '[': '［', ']': '］' } as Record<string, string>)[ch] ?? '_')
        .replace(/[.\s]+$/g, '')
        .trim();
    return name || '未命名文章';
}

export class CreateArticleModal extends Modal {
    private titleInput!: HTMLInputElement;
    private statusSelect!: HTMLSelectElement;
    private tagsInput!: HTMLInputElement;
    private placesInput!: HTMLInputElement;
    private fullwidthSelect!: HTMLSelectElement;
    private messageEl!: HTMLElement;

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin
    ) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal');
        this.titleEl.setText('新建博客文章');
        clear(this.contentEl);
        this.titleInput = input('文章标题（可中文）', '');
        this.contentEl.appendChild(label('标题', this.titleInput));
        this.statusSelect = select(
            [
                { value: 'draft', label: 'draft（草稿）' },
                { value: 'published', label: 'published（发布）' }
            ],
            'draft'
        );
        this.contentEl.appendChild(label('status', this.statusSelect));
        this.tagsInput = input('标签，逗号分隔，例如：随笔, 读书', '');
        this.contentEl.appendChild(label('tags', this.tagsInput));
        this.placesInput = input('地点，逗号分隔（可选）', '');
        this.contentEl.appendChild(label('places', this.placesInput));
        this.fullwidthSelect = select(
            [
                { value: 'false', label: '普通宽度' },
                { value: 'true', label: '全宽 fullwidth' }
            ],
            'false'
        );
        this.contentEl.appendChild(label('fullwidth', this.fullwidthSelect));
        this.messageEl = el('p', 'abp-warning');
        this.contentEl.appendChild(this.messageEl);
        const actions = el('div', 'abp-modal-actions');
        actions.appendChild(button('创建并打开', () => void this.create(), 'abp-btn abp-btn-primary'));
        actions.appendChild(button('取消', () => this.close(), 'abp-btn'));
        this.contentEl.appendChild(actions);
        this.titleInput.focus();
        this.titleInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') void this.create();
        });
    }

    onClose(): void {
        clear(this.contentEl);
    }

    private async create(): Promise<void> {
        const title = this.titleInput.value.trim();
        if (!title) {
            this.messageEl.textContent = '请先填写文章标题。';
            return;
        }
        const now = new Date();
        const parts = beijingParts(now);
        const splitList = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
        const content = buildArticleTemplate({
            title,
            date: now,
            status: this.statusSelect.value === 'published' ? 'published' : 'draft',
            tags: splitList(this.tagsInput.value),
            places: splitList(this.placesInput.value),
            fullwidth: this.fullwidthSelect.value === 'true'
        });
        const blogRoot = '55-Blog';
        const yearFolder = `${blogRoot}/${parts.date.slice(0, 4)}`;
        const baseFolder = this.app.vault.getAbstractFileByPath(normalizePath(blogRoot))
            ? yearFolder
            : (this.app.workspace.getActiveFile()?.parent?.path ?? '');
        const folder = normalizePath(baseFolder);
        if (folder && !this.app.vault.getAbstractFileByPath(folder)) {
            try {
                await this.app.vault.createFolder(folder);
            } catch {
                // 已存在或并发创建时忽略
            }
        }
        const fileBase = safeFileName(title);
        let path = normalizePath(folder ? `${folder}/${fileBase}.md` : `${fileBase}.md`);
        let suffix = 2;
        while (this.app.vault.getAbstractFileByPath(path)) {
            path = normalizePath(folder ? `${folder}/${fileBase} (${suffix}).md` : `${fileBase} (${suffix}).md`);
            suffix += 1;
        }
        try {
            const file = await this.app.vault.create(path, content);
            if (file instanceof TFile) {
                await this.app.workspace.getLeaf(false).openFile(file);
            }
            this.close();
        } catch (error) {
            this.messageEl.textContent = `创建失败：${error instanceof Error ? error.message : String(error)}`;
            new Notice(`创建失败：${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
