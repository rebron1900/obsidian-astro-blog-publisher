import { Modal, Notice, TFile, normalizePath, type App } from 'obsidian';
import type AstroBlogPublisherPlugin from '../main';
import { beijingParts, buildArticleTemplate, slugifyTitle } from '../templates';
import { button, clear, el, input, label, select } from './dom';
import { ValueInput } from './ValueInput';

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
    private tagsInput!: ValueInput;
    private placesInput!: ValueInput;
    private albumsInput!: ValueInput;
    private fullwidthSelect!: HTMLSelectElement;
    private slugPreview!: HTMLElement;
    private slugDir!: HTMLElement;
    private metaHint!: HTMLElement;
    private messageEl!: HTMLElement;

    constructor(
        app: App,
        private readonly plugin: AstroBlogPublisherPlugin
    ) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.addClass('abp-modal', 'abp-modal-form');
        this.titleEl.addClass('abp-form-title');
        this.titleEl.setText('新建博客文章');
        clear(this.contentEl);
        const body = el('div', 'abp-form-body');
        this.contentEl.appendChild(body);

        this.titleInput = input('文章标题（可中文）', '');
        body.appendChild(label('标题', this.titleInput));

        // slug 预览直接给出完整落库路径，避免只知道文件名不知道进哪个目录
        this.slugPreview = el('code', 'abp-slug-preview', '');
        this.slugDir = el('span', 'abp-slug-dir', `55-Blog/${beijingParts(new Date()).date.slice(0, 4)}/`);
        const slugRow = el('div', 'abp-slug-row');
        slugRow.appendChild(el('span', 'abp-field-label', 'slug'));
        const slugPath = el('span', 'abp-slug-path');
        slugPath.appendChild(this.slugDir);
        slugPath.appendChild(this.slugPreview);
        slugPath.appendChild(el('span', 'abp-slug-ext', '.md'));
        slugRow.appendChild(slugPath);
        body.appendChild(slugRow);

        // status 与 fullwidth 并排，少占一屏
        const grid = el('div', 'abp-form-grid');
        this.statusSelect = select(
            [
                { value: 'draft', label: 'draft（草稿）' },
                { value: 'published', label: 'published（发布）' }
            ],
            'draft'
        );
        grid.appendChild(label('发布状态', this.statusSelect));
        this.fullwidthSelect = select(
            [
                { value: 'false', label: '普通宽度' },
                { value: 'true', label: '全宽 fullwidth' }
            ],
            'false'
        );
        grid.appendChild(label('版式宽度', this.fullwidthSelect));
        body.appendChild(grid);

        // 三个多值字段共用 Vault 已有 frontmatter 的高频候选；输入即筛，另给 4 个快捷添加
        const emptyMeta = () => this.plugin.getBlogMeta();
        this.tagsInput = new ValueInput({
            placeholder: '输入筛选标签，回车添加（可自由输入新标签）',
            suggestions: () => emptyMeta().tags,
            quickAdd: 4
        });
        body.appendChild(label('标签 tags', this.tagsInput.el));
        this.placesInput = new ValueInput({
            placeholder: '输入筛选地点，回车添加',
            suggestions: () => emptyMeta().places,
            quickAdd: 3
        });
        body.appendChild(label('地点 places', this.placesInput.el));
        this.albumsInput = new ValueInput({
            placeholder: '输入筛选相册 slug，回车添加',
            suggestions: () => emptyMeta().albums,
            quickAdd: 3
        });
        body.appendChild(label('关联相册 albums', this.albumsInput.el));

        this.metaHint = el('p', 'abp-hint', '正在读取 55-Blog 里已有的标签 / 地点 / 相册…');
        body.appendChild(this.metaHint);

        this.messageEl = el('p', 'abp-warning');
        body.appendChild(this.messageEl);

        const footer = el('div', 'abp-modal-actions abp-form-footer');
        footer.appendChild(el('span', 'abp-form-footer-hint', '生成 Frontmatter 后自动打开编辑'));
        const actions = el('div', 'abp-form-footer-actions');
        actions.appendChild(button('取消', () => this.close(), 'abp-btn'));
        actions.appendChild(button('创建并打开', () => void this.create(), 'abp-btn abp-btn-primary'));
        footer.appendChild(actions);
        this.contentEl.appendChild(footer);

        const updateSlug = () => {
            this.slugPreview.setText(slugifyTitle(this.titleInput.value.trim() || '未命名文章'));
        };
        updateSlug();
        this.titleInput.addEventListener('input', updateSlug);
        this.titleInput.focus();
        this.titleInput.addEventListener('keydown', (event) => {
            if (event.isComposing) return;
            if (event.key === 'Enter') void this.create();
        });

        void this.plugin.ensureBlogMeta().then((meta) => {
            const total = meta.tags.length + meta.places.length + meta.albums.length;
            this.metaHint.setText(
                total
                    ? `候选来自 55-Blog 已有文章：标签 ${meta.tags.length} 个 · 地点 ${meta.places.length} 个 · 相册 ${meta.albums.length} 个（高频优先）`
                    : '55-Blog 里还没有可复用的标签 / 地点 / 相册，可直接输入新值。'
            );
            // 弹窗是同步构建的，构造时 Vault 索引可能还是空的；就绪后补回「+ 高频候选」快捷按钮
            this.tagsInput.refreshQuickAdd();
            this.placesInput.refreshQuickAdd();
            this.albumsInput.refreshQuickAdd();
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
        const content = buildArticleTemplate({
            title,
            date: now,
            status: this.statusSelect.value === 'published' ? 'published' : 'draft',
            tags: this.tagsInput.getValues(),
            places: this.placesInput.getValues(),
            albums: this.albumsInput.getValues(),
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
