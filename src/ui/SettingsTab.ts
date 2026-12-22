import { Notice, PluginSettingTab, Setting, type App } from 'obsidian';
import type AstroBlogPublisherPlugin from '../main';

export class AstroBlogSettingTab extends PluginSettingTab {
    constructor(app: App, private readonly plugin: AstroBlogPublisherPlugin) {
        super(app, plugin);
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();
        containerEl.createEl('h2', { text: 'Astro Blog Publisher' });
        containerEl.createEl('p', {
            cls: 'abp-settings-hint',
            text: '这里只保存公开可分享设置；插件不保存、不写入任何管理端密钥。data.json 可安全随 Vault 进 Git。'
        });

        new Setting(containerEl)
            .setName('cards-picker-index.json 远程地址')
            .setDesc('例如 https://1900.live/cards-picker-index.json；留空则只读本机文件。')
            .addText((text) =>
                text
                    .setPlaceholder('https://example.com/cards-picker-index.json')
                    .setValue(this.plugin.settings.cardsIndexUrl)
                    .onChange(async (value) => {
                        this.plugin.settings.cardsIndexUrl = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('cards-picker-index.json 本机路径')
            .setDesc('Vault 内相对路径或桌面绝对路径；本机文件优先于远程地址。')
            .addText((text) =>
                text
                    .setPlaceholder('例如 55-Blog/_data/cards-picker-index.json')
                    .setValue(this.plugin.settings.cardsIndexLocalPath)
                    .onChange(async (value) => {
                        this.plugin.settings.cardsIndexLocalPath = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('卡片缓存路径')
            .setDesc('远程拉取成功后写入这里的公开 JSON 缓存；失败时继续使用旧缓存。')
            .addText((text) =>
                text.setValue(this.plugin.settings.cardsCachePath).onChange(async (value) => {
                    this.plugin.settings.cardsCachePath = value.trim();
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('photo-api 公开地址')
            .setDesc('只使用 /public-manifest 与 /ratings 公开接口，绝不调用管理端接口。')
            .addText((text) =>
                text
                    .setPlaceholder('https://1900.live/photos-api')
                    .setValue(this.plugin.settings.photoApiBase)
                    .onChange(async (value) => {
                        this.plugin.settings.photoApiBase = value.trim().replace(/\/+$/, '');
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('免令牌公开快照地址（可选）')
            .setDesc('实时 /public-manifest 需要 X-Sync-Token 时自动回落到这个公开 JSON（仓库 src/data/photos.json，随站点构建更新）。留空则不回落。')
            .addText((text) =>
                text
                    .setPlaceholder('https://raw.githubusercontent.com/<owner>/astro-book/main/src/data/photos.json')
                    .setValue(this.plugin.settings.photoManifestFallbackUrl)
                    .onChange(async (value) => {
                        this.plugin.settings.photoManifestFallbackUrl = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('照片清单缓存路径')
            .addText((text) =>
                text.setValue(this.plugin.settings.photoManifestCachePath).onChange(async (value) => {
                    this.plugin.settings.photoManifestCachePath = value.trim();
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('photo-api 只读令牌文件（可选，绝不写入 Vault）')
            .setDesc('仅当 /public-manifest 需要 X-Sync-Token 时使用。默认 ~/.astro-blog-publisher.json，内容支持 {"PHOTOS_SYNC_TOKEN":"…"}；令牌只读进请求头，不写入 data.json。文件在 Vault 内会被拒读，非 https 清单地址不携带令牌。')
            .addText((text) =>
                text.setValue(this.plugin.settings.photoSyncTokenFile).onChange(async (value) => {
                    this.plugin.settings.photoSyncTokenFile = value.trim();
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('评分缓存路径')
            .addText((text) =>
                text.setValue(this.plugin.settings.photoRatingsCachePath).onChange(async (value) => {
                    this.plugin.settings.photoRatingsCachePath = value.trim();
                    await this.plugin.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName('photos 块默认 limit')
            .setDesc('动态相册选择器默认输出多少张预览（1–500）。')
            .addText((text) =>
                text.setValue(String(this.plugin.settings.defaultLimit)).onChange(async (value) => {
                    const limit = Number(value);
                    if (Number.isInteger(limit) && limit > 0 && limit <= 500) {
                        this.plugin.settings.defaultLimit = limit;
                        await this.plugin.saveSettings();
                    }
                })
            );

        new Setting(containerEl)
            .setName('卡片每页条数')
            .setDesc('卡片选择器分页大小（建议 30–80，5000+ 条也能流畅）。')
            .addText((text) =>
                text.setValue(String(this.plugin.settings.cardsPageSize)).onChange(async (value) => {
                    const size = Number(value);
                    if (Number.isInteger(size) && size >= 10 && size <= 200) {
                        this.plugin.settings.cardsPageSize = size;
                        await this.plugin.saveSettings();
                    }
                })
            );

        new Setting(containerEl)
            .setName('网络超时（毫秒）')
            .addText((text) =>
                text.setValue(String(this.plugin.settings.requestTimeoutMs)).onChange(async (value) => {
                    const timeout = Number(value);
                    if (Number.isInteger(timeout) && timeout >= 1000 && timeout <= 60000) {
                        this.plugin.settings.requestTimeoutMs = timeout;
                        await this.plugin.saveSettings();
                    }
                })
            );

        new Setting(containerEl)
            .setName('刷新公开数据')
            .setDesc('立即重新拉取卡片索引与照片公开清单；失败会保留旧缓存。')
            .addButton((btn) =>
                btn.setButtonText('刷新卡片索引').onClick(async () => {
                    btn.setDisabled(true);
                    const result = await this.plugin.reloadCards();
                    btn.setDisabled(false);
                    new Notice(result);
                })
            )
            .addButton((btn) =>
                btn.setButtonText('刷新照片清单').onClick(async () => {
                    btn.setDisabled(true);
                    const result = await this.plugin.reloadPhotos();
                    btn.setDisabled(false);
                    new Notice(result);
                })
            );
    }
}
