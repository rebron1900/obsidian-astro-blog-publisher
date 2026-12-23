import { Notice, PluginSettingTab, type App } from 'obsidian';
import type AstroBlogPublisherPlugin from '../main';
import { button, el, input } from './dom';
import { describeDataStatus, validateInteger, type DataStatusInput } from './ui-logic';

interface StatusCardRefs {
    root: HTMLElement;
    countEl: HTMLElement;
    sourceEl: HTMLElement;
    noteEl: HTMLElement;
    refreshBtn: HTMLButtonElement;
}

interface TextFieldOptions {
    name: string;
    desc?: string;
    value: string;
    placeholder?: string;
    /** 输入即时保存（写 data.json） */
    onSave: (value: string) => Promise<void>;
}

interface NumberFieldOptions extends Omit<TextFieldOptions, 'onSave' | 'value'> {
    value: number;
    min: number;
    max: number;
    /** 单位/范围提示，如「1–500」 */
    rangeText?: string;
    onSave: (value: number) => Promise<void>;
}

export class AstroBlogSettingTab extends PluginSettingTab {
    private cardsCard: StatusCardRefs | null = null;
    private photoCard: StatusCardRefs | null = null;

    constructor(app: App, private readonly plugin: AstroBlogPublisherPlugin) {
        super(app, plugin);
    }

    display(): void {
        const root = this.containerEl;
        root.empty();
        root.addClass('abp-settings');

        const head = el('div', 'abp-settings-head');
        const titles = el('div', 'abp-settings-titles');
        titles.appendChild(el('h2', undefined, 'Astro Blog Publisher'));
        titles.appendChild(
            el('p', 'abp-settings-hint', '管理文章模板、时间线卡片索引与公开照片清单的数据源；只保存公开设置，不保存、不写入任何密钥。')
        );
        head.appendChild(titles);
        head.appendChild(el('span', 'abp-badge abp-badge-safe', '● 仅公开数据 · 无密钥'));
        root.appendChild(head);

        // 状态概览：卡片索引 / 照片清单各一张，独立刷新
        const grid = el('div', 'abp-status-grid');
        this.cardsCard = this.buildStatusCard(grid, 'cards', '卡片索引');
        this.photoCard = this.buildStatusCard(grid, 'photos', '照片清单');
        root.appendChild(grid);
        this.renderStatusCards();

        // 核心数据源
        this.section(root, '核心数据源');
        this.textField(root, {
            name: '卡片索引远程地址',
            desc: 'cards-picker-index.json 的公开 URL；留空则只读本机文件。',
            value: this.plugin.settings.cardsIndexUrl,
            placeholder: 'https://example.com/cards-picker-index.json',
            onSave: async (value) => {
                this.plugin.settings.cardsIndexUrl = value;
                await this.plugin.saveSettings();
            }
        });
        this.textField(root, {
            name: '卡片索引本机路径',
            desc: '优先于远程地址；支持 Vault 相对路径或桌面绝对路径。',
            value: this.plugin.settings.cardsIndexLocalPath,
            placeholder: '例如 55-Blog/_data/cards-picker-index.json',
            onSave: async (value) => {
                this.plugin.settings.cardsIndexLocalPath = value;
                await this.plugin.saveSettings();
            }
        });
        this.textField(root, {
            name: '照片公开 API 地址',
            desc: '只请求 /public-manifest 与 /ratings 公开只读接口，绝不调用管理端接口。',
            value: this.plugin.settings.photoApiBase,
            placeholder: 'https://1900.live/photos-api',
            onSave: async (value) => {
                this.plugin.settings.photoApiBase = value.replace(/\/+$/, '');
                await this.plugin.saveSettings();
            }
        });
        this.textField(root, {
            name: '免令牌公开快照地址（可选）',
            desc: '主接口需要令牌或不可用时自动回落到这个公开 JSON（仓库 src/data/photos.json）；留空则不回落。',
            value: this.plugin.settings.photoManifestFallbackUrl,
            placeholder: 'https://raw.githubusercontent.com/<owner>/astro-book/main/src/data/photos.json',
            onSave: async (value) => {
                this.plugin.settings.photoManifestFallbackUrl = value;
                await this.plugin.saveSettings();
            }
        });

        // 显示默认项
        this.section(root, '显示默认项');
        this.numberField(root, {
            name: '动态相册默认 limit',
            desc: 'photos 选择器默认输出的预览张数（1–500）。',
            value: this.plugin.settings.defaultLimit,
            min: 1,
            max: 500,
            onSave: async (value) => {
                this.plugin.settings.defaultLimit = value;
                await this.plugin.saveSettings();
            }
        });
        this.numberField(root, {
            name: '卡片选择器每页条数',
            desc: '建议 30–80 条（允许 10–200）。',
            value: this.plugin.settings.cardsPageSize,
            min: 10,
            max: 200,
            onSave: async (value) => {
                this.plugin.settings.cardsPageSize = value;
                await this.plugin.saveSettings();
            }
        });

        // 高级项折叠：排在最后，日常不需要看
        const details = el('details', 'abp-details');
        details.appendChild(el('summary', 'abp-details-summary', '高级：缓存路径、只读令牌与网络超时'));
        this.textField(details, {
            name: 'photo-api 只读令牌文件（可选，Vault 外）',
            desc: '默认 ~/.astro-blog-publisher.json；仅当 /public-manifest 需要 X-Sync-Token 时使用。令牌只读进请求头，不写入 data.json，Vault 内文件会被拒读。',
            value: this.plugin.settings.photoSyncTokenFile,
            onSave: async (value) => {
                this.plugin.settings.photoSyncTokenFile = value;
                await this.plugin.saveSettings();
            }
        });
        this.textField(details, {
            name: '卡片缓存路径',
            desc: '远程拉取成功后写入；失败时回落旧缓存。',
            value: this.plugin.settings.cardsCachePath,
            onSave: async (value) => {
                this.plugin.settings.cardsCachePath = value;
                await this.plugin.saveSettings();
            }
        });
        this.textField(details, {
            name: '照片清单缓存路径',
            value: this.plugin.settings.photoManifestCachePath,
            onSave: async (value) => {
                this.plugin.settings.photoManifestCachePath = value;
                await this.plugin.saveSettings();
            }
        });
        this.textField(details, {
            name: '评分缓存路径',
            value: this.plugin.settings.photoRatingsCachePath,
            onSave: async (value) => {
                this.plugin.settings.photoRatingsCachePath = value;
                await this.plugin.saveSettings();
            }
        });
        this.numberField(details, {
            name: '网络超时（毫秒）',
            desc: '允许 1000–60000 ms。',
            value: this.plugin.settings.requestTimeoutMs,
            min: 1000,
            max: 60000,
            onSave: async (value) => {
                this.plugin.settings.requestTimeoutMs = value;
                await this.plugin.saveSettings();
            }
        });
        root.appendChild(details);
    }

    private section(parent: HTMLElement, title: string): void {
        parent.appendChild(el('h3', 'abp-settings-section', title));
    }

    private buildStatusCard(parent: HTMLElement, kind: 'cards' | 'photos', title: string): StatusCardRefs {
        const root = el('section', `abp-status-card is-${kind}`);
        const head = el('div', 'abp-status-card-head');
        head.appendChild(el('span', 'abp-status-card-title', title));
        const refreshBtn = button('刷新', () => void this.refresh(kind), 'abp-btn abp-btn-ghost abp-status-refresh');
        head.appendChild(refreshBtn);
        root.appendChild(head);
        const countEl = el('div', 'abp-status-card-value');
        const sourceEl = el('div', 'abp-status-card-source');
        const noteEl = el('div', 'abp-status-card-note');
        root.appendChild(countEl);
        root.appendChild(sourceEl);
        root.appendChild(noteEl);
        parent.appendChild(root);
        return { root, countEl, sourceEl, noteEl, refreshBtn };
    }

    private renderStatusCards(): void {
        this.renderStatusCard(this.cardsCard, 'cards', this.plugin.getCardsStatus());
        this.renderStatusCard(this.photoCard, 'photos', this.plugin.getPhotoStatus());
    }

    private renderStatusCard(refs: StatusCardRefs | null, kind: 'cards' | 'photos', status: DataStatusInput): void {
        if (!refs) return;
        const text = describeDataStatus(kind, status);
        refs.countEl.setText(text.countText);
        refs.sourceEl.setText(text.sourceText);
        refs.noteEl.setText(text.note);
        refs.noteEl.style.display = text.note ? '' : 'none';
        refs.root.classList.remove('is-ok', 'is-warn', 'is-error');
        refs.root.classList.add(`is-${text.tone}`);
    }

    private async refresh(kind: 'cards' | 'photos'): Promise<void> {
        const refs = kind === 'cards' ? this.cardsCard : this.photoCard;
        if (!refs) return;
        refs.refreshBtn.disabled = true;
        refs.refreshBtn.setText('刷新中…');
        try {
            const message = kind === 'cards' ? await this.plugin.reloadCards() : await this.plugin.reloadPhotos();
            new Notice(message);
        } finally {
            refs.refreshBtn.disabled = false;
            refs.refreshBtn.setText('刷新');
            this.renderStatusCards();
        }
    }

    private textField(parent: HTMLElement, options: TextFieldOptions): HTMLInputElement {
        const wrap = el('div', 'abp-settings-field');
        wrap.appendChild(el('div', 'abp-settings-label', options.name));
        if (options.desc) wrap.appendChild(el('div', 'abp-settings-desc', options.desc));
        const control = input(options.placeholder ?? '', options.value);
        control.addEventListener('change', () => {
            void options.onSave(control.value.trim());
        });
        wrap.appendChild(control);
        parent.appendChild(wrap);
        return control;
    }

    private numberField(parent: HTMLElement, options: NumberFieldOptions): HTMLInputElement {
        const wrap = el('div', 'abp-settings-field');
        wrap.appendChild(el('div', 'abp-settings-label', options.name));
        if (options.desc) wrap.appendChild(el('div', 'abp-settings-desc', options.desc));
        const control = input(options.rangeText ?? `${options.min}–${options.max}`, String(options.value), 'number');
        control.min = String(options.min);
        control.max = String(options.max);
        control.step = '1';
        const errorEl = el('div', 'abp-field-error');
        errorEl.style.display = 'none';
        let lastValid = options.value;
        control.addEventListener('input', () => {
            const result = validateInteger(control.value, options.min, options.max);
            if (result.value === null) {
                errorEl.setText(result.error);
                errorEl.style.display = '';
                control.classList.add('is-invalid');
                return;
            }
            errorEl.style.display = 'none';
            control.classList.remove('is-invalid');
            lastValid = result.value;
            void options.onSave(result.value);
        });
        control.addEventListener('blur', () => {
            // 失焦仍非法时恢复最后一次保存的合法值，避免界面与磁盘配置不一致
            const result = validateInteger(control.value, options.min, options.max);
            if (result.value === null) {
                errorEl.style.display = 'none';
                control.classList.remove('is-invalid');
                control.value = String(lastValid);
            }
        });
        wrap.appendChild(control);
        wrap.appendChild(errorEl);
        parent.appendChild(wrap);
        return control;
    }
}
