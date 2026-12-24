import { editorLivePreviewField, MarkdownRenderChild, MarkdownView, Notice, Plugin, requestUrl, type Editor, type MarkdownPostProcessorContext } from 'obsidian';
import { promises as fs } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { normalizeCardsIndex } from './cards';
import { computeBlockReplacement, computeBlockWithCaptionReplacement } from './block-replace';
import type { TextCache } from './cache';
import { loadJsonWithFallback, type HttpGet, type LocalTextReader } from './data-source';
import { createLivePreviewExtension, refreshLivePreviewEffect } from './live-preview';
import { expandHome, resolveExternalFilePath } from './paths';
import { loadPhotoData } from './photo-source';
import type { PreviewContext } from './preview';
import { createShortcodeRenderer, type ShortcodeRenderer } from './shortcode-render';
import { parseShortcodeBlock } from './shortcodes';
import { ShortcodeSuggest } from './suggest';
import { INSERT_TEMPLATES, type InsertTemplateKey } from './templates';
import { DEFAULT_SETTINGS, type AstroBlogSettings, type CardsPickerSnapshot, type PhotoData, type PickerCard } from './types';
import { collectBlogMeta, type BlogMetaCounts } from './vault-meta';
import { CardPickerModal } from './ui/CardPickerModal';
import { CreateArticleModal } from './ui/CreateArticleModal';
import { PhotosPickerModal } from './ui/PhotosPickerModal';
import type { PickerMode } from './ui/photos-picker-logic';
import { AstroBlogSettingTab } from './ui/SettingsTab';
import type { DataSourceKind, DataStatusInput } from './ui/ui-logic';

/** 桌面版文件缓存：Vault 相对路径 / 绝对路径 / ~ 均可；写入使用同目录临时文件再 rename。 */
class DesktopTextCache implements TextCache {
    constructor(private readonly basePath: string) {}

    private resolvePath(pathText: string): string {
        const expanded = expandHome(pathText).replace(/\\/g, '/');
        return isAbsolute(expanded) ? expanded : resolve(this.basePath, expanded);
    }

    async read(pathText: string): Promise<string | null> {
        try {
            return await fs.readFile(this.resolvePath(pathText), 'utf8');
        } catch {
            return null;
        }
    }

    async write(pathText: string, content: string): Promise<void> {
        const target = this.resolvePath(pathText);
        await fs.mkdir(dirname(target), { recursive: true });
        const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
        await fs.writeFile(tmp, content, 'utf8');
        await fs.rename(tmp, target);
    }
}

/** 由短代码块处理器创建，交给 MarkdownRenderChild 管理刷新注册与卸载清理。 */
class ShortcodeRenderChild extends MarkdownRenderChild {
    constructor(
        containerEl: HTMLElement,
        private readonly renderer: ShortcodeRenderer,
        private readonly registry: Set<() => void>
    ) {
        super(containerEl);
    }

    onload(): void {
        this.registry.add(this.renderer.render);
    }

    onunload(): void {
        this.registry.delete(this.renderer.render);
        this.renderer.dispose();
    }
}

export default class AstroBlogPublisherPlugin extends Plugin {
    settings: AstroBlogSettings = { ...DEFAULT_SETTINGS };
    private cardsSnapshot: CardsPickerSnapshot | null = null;
    private photoData: PhotoData | null = null;
    private photoError = '';
    private photoTokenNotice = '';
    private photoFallbackUsed = false;
    private cardsError = '';
    /** 最近一次卡片索引的数据来源与时间，只用于设置页状态卡展示 */
    private cardsSource: DataSourceKind = '';
    private cardsStale = false;
    private cardsLoadedAt = 0;
    private photoSource: DataSourceKind = '';
    private photoStale = false;
    private photosLoadedAt = 0;
    private dataVersion = 0;
    private readingRenderers = new Set<() => void>();
    private cache!: TextCache;
    private cardsLoading: Promise<void> | null = null;
    private photosLoading: Promise<void> | null = null;
    private blogMeta: BlogMetaCounts = { tags: [], places: [], albums: [] };
    private blogMetaAt = 0;
    private blogMetaLoading: Promise<BlogMetaCounts> | null = null;

    async onload(): Promise<void> {
        await this.loadSettings();
        this.cache = new DesktopTextCache(this.vaultBasePath());

        this.addSettingTab(new AstroBlogSettingTab(this.app, this));
        this.registerCommands();
        this.registerEditorMenu();
        this.registerReadingView();
        this.registerEditorExtension(
            createLivePreviewExtension({
                getPreviewContext: () => this.previewContext(),
                getVersion: () => this.dataVersion,
                isLivePreviewEnabled: (state) => {
                    try {
                        const field = editorLivePreviewField as typeof editorLivePreviewField | undefined;
                        if (!field) return true;
                        return Boolean(state.field(field, false));
                    } catch {
                        return true;
                    }
                }
            })
        );
        this.registerEditorSuggest(new ShortcodeSuggest(this));

        // 不阻塞启动；后台读取失败时保留旧缓存并在界面提示。
        void this.ensureCardsLoaded();
        void this.ensurePhotosLoaded();
    }

    async loadSettings(): Promise<void> {
        const loaded = (await this.loadData()) as Partial<AstroBlogSettings> | null;
        this.settings = { ...DEFAULT_SETTINGS, ...(loaded || {}) };
        this.settings.cardsIndexUrl = String(this.settings.cardsIndexUrl ?? '').trim();
        this.settings.cardsIndexLocalPath = String(this.settings.cardsIndexLocalPath ?? '').trim();
        this.settings.photoApiBase = String(this.settings.photoApiBase ?? '').trim().replace(/\/+$/, '');
        this.settings.photoManifestFallbackUrl = String(this.settings.photoManifestFallbackUrl ?? '').trim();
    }

    async saveSettings(): Promise<void> {
        await this.saveData(this.settings);
    }

    private registerCommands(): void {
        this.addCommand({ id: 'new-blog-article', name: '新建博客文章（Frontmatter 模板）', callback: () => this.openCreateArticle() });
        const inserts: Array<{ id: string; name: string; key: InsertTemplateKey }> = [
            { id: 'insert-gallery', name: '插入 gallery 多图', key: 'gallery' },
            { id: 'insert-photos', name: '插入 photos 相册（模板）', key: 'photos' },
            { id: 'insert-card', name: '插入 card 卡片（模板）', key: 'card' },
            { id: 'insert-bookmark', name: '插入 bookmark 书签', key: 'bookmark' },
            { id: 'insert-embed', name: '插入 embed 嵌入', key: 'embed' },
            { id: 'insert-video', name: '插入 video 视频', key: 'video' },
            { id: 'insert-info-callout', name: '插入 [!info] 提示块', key: 'infoCallout' },
            { id: 'insert-faq-callout', name: '插入 [!faq]- 折叠块', key: 'faqCallout' },
            { id: 'insert-image', name: '插入单图/图注', key: 'image' },
            { id: 'insert-image-wide', name: '插入宽图（<!-- wide -->）/图注', key: 'imageWide' }
        ];
        for (const item of inserts) {
            if (item.key === 'gallery') {
                // gallery 多图走选择器弹窗（照片标签选多张 + 介绍输入），不再只给裸模板
                this.addCommand({ id: item.id, name: item.name, callback: () => this.openPhotosPicker('photo') });
                continue;
            }
            this.addCommand({ id: item.id, name: item.name, editorCallback: (editor) => this.insertText(INSERT_TEMPLATES[item.key], editor) });
        }
        this.addCommand({ id: 'open-card-picker', name: '打开 8 类时间线卡片选择器', callback: () => this.openCardPicker() });
        this.addCommand({ id: 'open-photos-picker', name: '打开照片/动态相册选择器', callback: () => this.openPhotosPicker() });
        this.addCommand({
            id: 'refresh-public-data',
            name: '刷新公开卡片与照片数据',
            callback: async () => {
                const [cards, photos] = await Promise.all([this.reloadCards(), this.reloadPhotos()]);
                new Notice(`卡片：${cards}\n照片：${photos}`);
            }
        });
    }

    private registerEditorMenu(): void {
        this.registerEvent(
            this.app.workspace.on('editor-menu', (menu) => {
                menu.addSeparator();
                menu.addItem((item) =>
                    item
                        .setTitle('插入公开卡片…')
                        .setIcon('layout-list')
                        .onClick(() => this.openCardPicker())
                );
                menu.addItem((item) =>
                    item
                        .setTitle('插入照片/相册…')
                        .setIcon('image')
                        .onClick(() => this.openPhotosPicker())
                );
                menu.addItem((item) =>
                    item
                        .setTitle('插入 gallery 多图…')
                        .setIcon('images')
                        .onClick(() => this.openPhotosPicker('photo'))
                );
                menu.addItem((item) =>
                    item
                        .setTitle('新建博客文章模板')
                        .setIcon('file-plus')
                        .onClick(() => this.openCreateArticle())
                );
            })
        );
    }

    private registerReadingView(): void {
        for (const language of ['gallery', 'photos', 'card', 'bookmark', 'embed', 'video']) {
            const editable = language === 'gallery' || language === 'photos' || language === 'card';
            this.registerMarkdownCodeBlockProcessor(language, (source, el, ctx: MarkdownPostProcessorContext) => {
                const options = editable
                    ? { onEdit: () => this.openEditModal(language, source, el, ctx) }
                    : {};
                const renderer = createShortcodeRenderer(language, source, el, () => this.previewContext(), options);
                ctx.addChild(new ShortcodeRenderChild(el, renderer, this.readingRenderers));
                // 首帧无条件渲染：Obsidian 传入的 el 此刻可能尚未挂载（isConnected === false）。
                renderer.render();
            });
        }
    }

    /** 打开对应弹窗的编辑态；提交时校验围栏块位置并原地替换。 */
    private openEditModal(language: string, source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
        const parsed = parseShortcodeBlock(language, source);
        if (!parsed) {
            new Notice('短代码无法解析，无法修改。');
            return;
        }
        const onSubmit = (text: string) => this.replaceBlockText(language, el, ctx, text);
        if (parsed.lang === 'card') {
            new CardPickerModal(this.app, this, { edit: { kind: parsed.kind, id: parsed.id }, onSubmit }).open();
            return;
        }
        if (parsed.lang === 'photos') {
            const ids = parsed.params.ids?.length ? parsed.params.ids : undefined;
            const range = computeBlockWithCaptionReplacement(ctx.getSectionInfo(el), 'photos');
            const caption = parsed.params.caption || (range.ok ? range.existingCaption : undefined);
            new PhotosPickerModal(this.app, this, {
                edit: ids ? { mode: 'album', ids, caption } : { mode: 'album', params: parsed.params, caption },
                onSubmit
            }).open();
            return;
        }
        if (parsed.lang === 'gallery') {
            const range = computeBlockWithCaptionReplacement(ctx.getSectionInfo(el), 'gallery');
            new PhotosPickerModal(this.app, this, {
                edit: { mode: 'photo', gallery: parsed.images, caption: range.ok ? range.existingCaption : undefined },
                onSubmit
            }).open();
        }
    }

    /** 找到与当前代码块所在文件匹配的可编辑 Markdown 视图（阅读视图/只读没有可编辑编辑器）。 */
    private editorForSourcePath(sourcePath: string): Editor | null {
        let found: Editor | null = null;
        this.app.workspace.iterateAllLeaves((leaf) => {
            if (found) return;
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) return;
            if (sourcePath && view.file?.path !== sourcePath) return;
            if (view.getMode?.() === 'preview') return;
            found = view.editor;
        });
        return found;
    }

    private replaceBlockText(language: string, el: HTMLElement, ctx: MarkdownPostProcessorContext, text: string): void {
        const info = ctx.getSectionInfo(el);
        const result = language === 'photos' || language === 'gallery'
            ? computeBlockWithCaptionReplacement(info, language)
            : computeBlockReplacement(info, language);
        if (!result.ok) throw new Error(result.error);
        const editor = this.editorForSourcePath(ctx.sourcePath);
        if (!editor) throw new Error('请在可编辑的 Markdown 视图中修改此代码块');
        editor.replaceRange(text, result.from, result.to);
    }

    /** 统一插入文本；无活动 Markdown 编辑器时提示。 */
    insertText(text: string, editorOverride?: Editor): void {
        const editor = editorOverride ?? this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
        if (!editor) {
            new Notice('请先打开一篇 Markdown 笔记再插入。');
            return;
        }
        const cursor = editor.getCursor();
        const line = editor.getLine(cursor.line);
        const prefix = line.trim() ? '\n\n' : '';
        editor.replaceSelection(`${prefix}${text}\n`);
    }

    openCreateArticle(): void {
        new CreateArticleModal(this.app, this).open();
    }

    openCardPicker(): void {
        new CardPickerModal(this.app, this).open();
    }

    openPhotosPicker(initialMode?: PickerMode): void {
        new PhotosPickerModal(this.app, this, initialMode ? { initialMode } : {}).open();
    }

    private async httpGet(url: string, timeoutMs: number, headers?: Record<string, string>): Promise<{ status: number; text: string }> {
        const request = requestUrl({ url, method: 'GET', headers, throw: false });
        const timeout = new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error(`请求超时（${timeoutMs}ms）`)), timeoutMs);
        });
        const response = await Promise.race([request, timeout]);
        return { status: response.status, text: response.text };
    }

    private localText: LocalTextReader = async (pathText: string) => {
        try {
            return await fs.readFile(this.resolveLocalPath(pathText), 'utf8');
        } catch {
            return null;
        }
    };

    private resolveLocalPath(pathText: string): string {
        const base = this.vaultBasePath();
        const expanded = expandHome(pathText).replace(/\\/g, '/');
        return isAbsolute(expanded) ? expanded : resolve(base, expanded);
    }

    private vaultBasePath(): string {
        const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
        return typeof adapter.getBasePath === 'function' ? adapter.getBasePath() : process.cwd();
    }

    previewContext(): PreviewContext {
        return { cards: this.cardsSnapshot?.items ?? [], photoData: this.photoData };
    }

    getCards(): PickerCard[] {
        return this.cardsSnapshot?.items ?? [];
    }

    getPhotoData(): PhotoData | null {
        return this.photoData;
    }

    getPhotoLoadError(): string {
        return this.photoError;
    }

    /** 设置页状态卡用的只读快照（不触发任何网络或磁盘读写）。 */
    getCardsStatus(): DataStatusInput {
        return {
            count: this.cardsSnapshot?.items.length ?? 0,
            source: this.cardsSource,
            stale: this.cardsStale,
            loadedAt: this.cardsLoadedAt,
            error: this.cardsError
        };
    }

    getPhotoStatus(): DataStatusInput {
        return {
            count: this.photoData?.manifest.photos.length ?? 0,
            albums: this.photoData?.manifest.albums.length ?? 0,
            source: this.photoSource,
            stale: this.photoStale,
            loadedAt: this.photosLoadedAt,
            error: this.photoError,
            fallbackUsed: this.photoFallbackUsed,
            ratingsAvailable: this.photoData?.ratingsAvailable
        };
    }

    /** 已缓存的 55-Blog frontmatter 候选（标签/地点/相册），供弹窗建议使用。 */
    getBlogMeta(): BlogMetaCounts {
        return this.blogMeta;
    }

    /** 轻量扫描 55-Blog/**\/*.md 的 frontmatter；默认 60s 内复用缓存，避免每次开弹窗都全库读。 */
    async ensureBlogMeta(maxAgeMs = 60_000): Promise<BlogMetaCounts> {
        if (this.blogMetaAt && Date.now() - this.blogMetaAt < maxAgeMs) return this.blogMeta;
        if (this.blogMetaLoading) return this.blogMetaLoading;
        this.blogMetaLoading = (async () => {
            const documents: string[] = [];
            const files = this.app.vault.getMarkdownFiles().filter((file) => /(^|\/)55-Blog\//.test(file.path));
            for (const file of files) {
                try {
                    documents.push(await this.app.vault.cachedRead(file));
                } catch {
                    // 单篇读失败就跳过，不影响其它候选
                }
            }
            this.blogMeta = collectBlogMeta(documents);
            this.blogMetaAt = Date.now();
            return this.blogMeta;
        })().finally(() => {
            this.blogMetaLoading = null;
        });
        return this.blogMetaLoading;
    }

    async ensureCardsLoaded(): Promise<void> {
        if (this.cardsSnapshot) return;
        if (this.cardsLoading) return this.cardsLoading;
        this.cardsLoading = this.loadCards().finally(() => {
            this.cardsLoading = null;
        });
        return this.cardsLoading;
    }

    async ensurePhotosLoaded(): Promise<void> {
        if (this.photoData) return;
        if (this.photosLoading) return this.photosLoading;
        this.photosLoading = this.loadPhotos().finally(() => {
            this.photosLoading = null;
        });
        return this.photosLoading;
    }

    /** 只读清单令牌只从 Vault 外的本机文件读取；命中 Vault 内（含符号链接）或不存在时返回空，不记录内容。 */
    private async readPhotoSyncToken(): Promise<string> {
        const pathText = String(this.settings.photoSyncTokenFile || '').trim();
        if (!pathText) return '';
        const resolved = await resolveExternalFilePath(pathText, { vaultBase: this.vaultBasePath() });
        if (!resolved.path) {
            if (resolved.error) this.photoTokenNotice = resolved.error;
            return '';
        }
        try {
            const text = await fs.readFile(resolved.path, 'utf8');
            const trimmed = text.trim();
            if (!trimmed) return '';
            if (trimmed.startsWith('{')) {
                const parsed = JSON.parse(trimmed) as Record<string, unknown>;
                return String(parsed.PHOTOS_SYNC_TOKEN ?? parsed.photoSyncToken ?? parsed.syncToken ?? '').trim();
            }
            return trimmed;
        } catch {
            return '';
        }
    }

    private async loadCards(): Promise<void> {
        try {
            const result = await loadJsonWithFallback<CardsPickerSnapshot>({
                url: this.settings.cardsIndexUrl,
                localPath: this.settings.cardsIndexLocalPath,
                cache: this.cache,
                cachePath: this.settings.cardsCachePath,
                http: this.httpGet,
                local: this.localText,
                parse: (raw) => normalizeCardsIndex(raw),
                timeoutMs: this.settings.requestTimeoutMs
            });
            this.cardsSource = result.source;
            this.cardsStale = result.stale;
            this.cardsLoadedAt = Date.now();
            if (result.data) {
                this.cardsSnapshot = result.data;
                this.cardsError = result.error || '';
                this.bumpVersion();
            } else {
                this.cardsError = result.error || '卡片索引为空';
            }
        } catch (error) {
            this.cardsError = error instanceof Error ? error.message : String(error);
            this.cardsSource = 'none';
            this.cardsStale = false;
            this.cardsLoadedAt = Date.now();
        }
    }

    private async loadPhotos(): Promise<void> {
        try {
            this.photoTokenNotice = '';
            const token = await this.readPhotoSyncToken();
            const data = await loadPhotoData({
                photoApiBase: this.settings.photoApiBase,
                manifestFallbackUrl: this.settings.photoManifestFallbackUrl,
                cache: this.cache,
                manifestCachePath: this.settings.photoManifestCachePath,
                ratingsCachePath: this.settings.photoRatingsCachePath,
                http: this.httpGet,
                local: this.localText,
                timeoutMs: this.settings.requestTimeoutMs,
                syncToken: token
            });
            this.photoData = data;
            this.photoFallbackUsed = data.usedFallback;
            this.photoSource = data.source as DataSourceKind;
            this.photoStale = data.stale;
            this.photosLoadedAt = Date.now();
            this.photoError = [data.warning, this.photoTokenNotice].filter(Boolean).join('；');
            this.bumpVersion();
        } catch (error) {
            this.photoError = error instanceof Error ? error.message : String(error);
        }
    }

    async reloadCards(): Promise<string> {
        await this.loadCards();
        return this.cardsSnapshot
            ? `公开卡片 ${this.cardsSnapshot.items.length} 条${this.cardsError ? `（${this.cardsError}）` : ''}`
            : `卡片索引不可用：${this.cardsError}`;
    }

    async reloadPhotos(): Promise<string> {
        await this.loadPhotos();
        if (!this.photoData) return `照片清单不可用：${this.photoError}`;
        const origin = this.photoFallbackUsed ? '（免令牌公开快照）' : '';
        return `公开照片 ${this.photoData.manifest.photos.length} 张${origin}${this.photoError ? `（${this.photoError}）` : ''}`;
    }

    private bumpVersion(): void {
        this.dataVersion += 1;
        this.refreshLivePreviews();
        for (const render of [...this.readingRenderers]) render();
    }

    private refreshLivePreviews(): void {
        this.app.workspace.iterateAllLeaves((leaf) => {
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) return;
            const cm = (view.editor as unknown as { cm?: { dispatch: (spec: unknown) => void } }).cm;
            try {
                cm?.dispatch({ effects: refreshLivePreviewEffect.of(null) });
            } catch {
                // 编辑器销毁竞态或不可用时不阻断数据加载。
            }
        });
    }
}
