# Astro Blog Publisher（PC 端 Obsidian 插件）

给 astro-book 的 Obsidian 博客工作流用的 **PC 桌面端**插件（`isDesktopOnly: true`）。
一期 T5 的短代码规范、8 类时间线卡片、9 维照片筛选和 Live Preview 预览都在这里落地；
插件不触发构建/推送、不调用管理端接口、不保存任何管理端密钥。

## 一、安装到 PC Obsidian

### 方式 A：通过 GitHub Release 下载（推荐，无需 Node）

1. 打开本仓库 Releases 页面（`https://github.com/rebron1900/obsidian-astro-blog-publisher/releases`），下载最新版本附件中的三个文件：`manifest.json`、`main.js`、`styles.css`。
2. 放到 Vault 的插件目录：
   ```
   <你的 Vault>/.obsidian/plugins/astro-blog-publisher/
     manifest.json
     main.js
     styles.css
   ```
3. Obsidian → 设置 → 第三方插件 → 关闭安全模式 → 启用 **Astro Blog Publisher**。
4. 进入插件设置，按下面“设置项”填写公开数据源。

### 方式 B：通过 BRAT 插件安装测试

1. 在 Obsidian 社区插件市场安装并启用 **BRAT**。
2. 打开 BRAT 设置 → **Add Beta plugin**，填入仓库地址：`rebron1900/obsidian-astro-blog-publisher`。
3. 启用 **Astro Blog Publisher**（BRAT 会自动拉取对应 Release 里的 `manifest.json`、`main.js`、`styles.css`）。

### 方式 C：本地源码构建

```bash
npm install --include=dev
npm run typecheck
npm run build
```

> `npm test` 里包含契约对拍测试（会只读引用同级目录 `../astro-book-photos/`）；单独克隆本仓库时只需 `npm run typecheck && npm run build`。

> 只需要运行产物时，复制 `manifest.json` / `main.js` / `styles.css` 即可，终端用户不需要 Node。

## 二、设置项

| 设置 | 说明 |
| --- | --- |
| `cardsIndexUrl` | `cards-picker-index.json` 远程地址；留空则只读本机文件。 |
| `cardsIndexLocalPath` | Vault 内相对路径或桌面绝对路径；本机文件优先于远程。 |
| `cardsCachePath` | 远程成功后的公开缓存路径，默认 `.obsidian/plugins/astro-blog-publisher/cache/cards-picker-index.json`。 |
| `photoApiBase` | photo-api 公开地址，默认 `https://1900.live/photos-api`。 |
| `photoManifestFallbackUrl` | 免令牌公开快照（仓库 `src/data/photos.json` 的 raw 地址）。`/public-manifest` 需要令牌或不可用时自动使用；留空则不回落。 |
| `photoManifestCachePath` | `/public-manifest` 缓存路径。 |
| `photoRatingsCachePath` | `/ratings` 缓存路径。 |
| `photoSyncTokenFile` | 可选：photo-api 只读清单令牌文件，默认 `~/.astro-blog-publisher.json`。**只读 Vault 外文件，绝不写入 Vault 或 data.json。** |
| `defaultLimit` | 动态 `photos` 块默认 limit（1–500）。 |
| `cardsPageSize` | 卡片选择器每页条数（10–200），5000+ 条也能分页浏览。 |
| `requestTimeoutMs` | 网络超时（1000–60000 ms）。 |

### photo-api 公开清单与令牌

photo-api 的 `/public-manifest` 在生产环境要求 `X-Sync-Token`（对应服务端 `PHOTOS_SYNC_TOKEN`），匿名访问**固定返回 401**——这是设计如此，不是故障（`/ratings`、`/health` 仍公开）。

插件的清单来源是**两级**：

1. 有令牌 → 直接拉 `/public-manifest`（最新，rev 随上传更新）；
2. 无令牌或主清单 401/不可用 → 自动回落到 `photoManifestFallbackUrl` 指向的免令牌公开快照（仓库里 `src/data/photos.json`，形状与 `/public-manifest` 完全一致，随每次站点构建更新）。选择器顶部会提示“已用公开快照”。
3. 两级都失败 → 继续用上一份缓存并提示，不会清空已选照片。

想用最新清单再配令牌：在 **Vault 外**创建（或在已有文件里加入）：

`~/.astro-blog-publisher.json`

```json
{
  "PHOTOS_SYNC_TOKEN": "由站点主人提供给你的只读清单令牌"
}
```

插件只会读取这个文件并把令牌放进 `/public-manifest` 的 `X-Sync-Token` 请求头；
**不会**把它写进 Vault、`data.json`、日志或聊天。文件也可以只放一行纯令牌文本。
`/ratings` 不需要该令牌；缺失时会自动降级为“无评分筛选”。

安全边界（代码层硬校验，不只靠约定）：

- 令牌文件解析后的**真实路径**（含符号链接）若落在当前 Vault 目录内，插件直接拒读并在选择器提示，不会读取内容；
- 只有 `photoApiBase` 是 `https:`（或显式本机回环 `http://localhost` / `127.0.0.1` / `[::1]`）时才携带 `X-Sync-Token`，明文 http 远程地址一律不带令牌并发提示。

> 不要给 photo-api 加匿名清单路由来绕过令牌：那属于线上变更，需站点主人批准。

## 三、命令与右键菜单

命令面板（Ctrl/Cmd+P）里搜索 `Astro Blog` / `插入`：

| 命令 | 作用 |
| --- | --- |
| 新建博客文章（Frontmatter 模板） | 输入中文标题，自动生成 ASCII slug、东八区 `published_at`、`status: draft`、tags/places/albums/fullwidth 等字段；默认写入 `55-Blog/YYYY/标题.md`（无该目录时写到当前笔记目录）。 |
| 插入 gallery 多图 | 打开照片选择器「照片」标签（选 2+ 张输出 `gallery` 多图，底部可填介绍；选 1 张输出单图）。 |
| 插入 photos 相册（模板） | 生成空的 ` ```photos ` 块。 |
| 插入 card 卡片（模板） | 生成空的 ` ```card ` 块。 |
| 插入 bookmark 书签 / embed 嵌入 / video 视频 | 对应的静态块模板。 |
| 插入 [!info] 提示块 / [!faq]- 折叠块 | Obsidian callout。 |
| 插入单图/图注 | `![]()` + 图注模板。 |
| 打开 8 类时间线卡片选择器 | 从缓存的 `cards-picker-index.json` 检索并插入标准 `card` 块。 |
| 打开照片/动态相册选择器 | 从 photo-api 公开清单做 9 维筛选、多选，插入动态或锁定 `photos` 块。 |
| 刷新公开卡片与照片数据 | 重新拉取；失败保留旧缓存并提示。 |

编辑器右键菜单也提供“插入公开卡片… / 插入照片/相册… / 插入 gallery 多图… / 新建博客文章模板”。
选择器弹窗底部「相册介绍（可选）」输入框可手写介绍，点「填入相册简介」会按当前筛选相册（或已选照片所属相册）带出相册简介再编辑；编辑已有块时自动回填原介绍，清空保存会移除旧介绍。
在空行或空格后输入 `/` 会出现快捷建议（可选入口，不替代命令面板）。

## 四、短代码语法（与一期 T5 对齐）

- `gallery`：每行 `图片地址 | 说明`；介绍写在代码块后紧跟的斜体行 `*介绍文字*`（站点自动折叠为 `<figcaption>` 图注）。
- `photos` 动态：`search`、`album`、`year`、`camera`、`lens`、`focal`、`rating`、`tags`、`tagMode`（`or`/`and`）、`sort`（`newest`/`oldest`）、`limit`、可选 `caption`（相册介绍，显示在胶片卡片底部 `<figcaption>`）。
- `photos` 锁定：写 `ids: ["ph_xxx", "ph_yyy"]`，站点构建时按给定顺序展示；填了介绍时附 `caption: "..."`。未填介绍不会自动带出相册简介，也兼容代码块后手写 `*介绍*` 行。
- `card`：`kind`（post/memo/neodb/strava/reading/media/health/music）、`id`、可选 `fallback`。
- `bookmark`：`url/title/description/author/publisher/icon/thumbnail`。
- `embed`：`src`、可选 `title`；`video`：`src/poster/width/height`。
- callout：`> [!info] 标题`、`> [!faq]- 标题`。

示例：

````markdown
```photos
album: "jieqi"
year: "2025"
tags: ["自然风光", "雪山"]
tagMode: "and"
rating: "5"
sort: "oldest"
limit: 12
```

```card
kind: "reading"
id: "2026-12-05:b93366faa"
fallback: "这天读的书"
```

```photos
ids: ["ph_4be182c53fb87f675475", "ph_xxx"]
```
````

插件产出的每种块都有独立测试，**只读导入** `astro-book-photos/scripts/lib/blog-sync.mjs` 做契约对拍，
保证一期 `sync-blog` 能 100% 解析；测试不会修改一期仓库。

## 五、Live Preview 与阅读视图

- 编辑态（CodeMirror 6 ViewPlugin + WidgetType）：
  - 光标在短代码块内时保留源码可编辑；
  - 光标移出后显示预览：gallery 网格、photos 匹配缩略图/数量/筛选摘要/动态或已锁定角标、card 类型徽标/标题/日期/摘要/封面、bookmark/embed/video 静态卡片；
  - `![]()` 远程图片（photos.996288.xyz / s3.996288.xyz / cdn.1900.live / unsplash.com 及任意安全 http(s)）显示缩略图，失败显示占位文字；
  - 不自动加载外部 iframe，只显示“在浏览器打开”的安全外跳按钮；
  - 数据未加载时显示占位，不阻塞打字。
- 阅读视图通过 `registerMarkdownCodeBlockProcessor` 对 6 种短代码实时渲染同样的预览。
- 预览数据来自内存缓存；设置里刷新后会通知打开的编辑器重绘。

## 六、安全与边界

- 所有 URL 只允许 `http:` / `https:`、站内相对路径 `/...` 与 `#anchor`；拒绝 `javascript:`、`data:`、`vbscript:`、`file:`。
- 全部 DOM 使用 `createElement` + `textContent` 构建，不用未转义 HTML 拼接。
- `cards-picker-index.json` 与 photo-api 清单本身只包含公开数据；插件再次过滤 `visibility`，绝不选择非公开条目。
- `.obsidian/plugins/astro-blog-publisher/data.json` 只存公开设置（URL、路径、分页、limit、超时），可随 Vault 进 Git；没有令牌字段。
- 不做移动端、图片上传、构建/发布触发；不调用 photo-api 管理端接口。

## 七、离线缓存与失败处理

- 远程成功：原子写入缓存。
- 远程失败：继续使用上次缓存并在选择器顶部显示提示，不会清空旧缓存。
- 卡片/照片互相独立：照片评分接口失败只降级评分筛选，不影响相册清单和图片选择。
- 本机 `cardsIndexLocalPath` 优先于远程；本机文件损坏时回落到远程/缓存。

## 八、已知限制

- **尚未在真实桌面 Obsidian GUI 中人工点测**：本轮验证到 TypeScript 类型检查、`npm test`、`npm run build` 与产物静态检查；GUI 里的右键菜单、Live Preview 光标体验、Modal 布局仍需在 Obsidian 桌面实际验收。
- `/public-manifest` 匿名固定 401（设计如此）：默认走仓库公开快照，要拿最新清单需把只读 `PHOTOS_SYNC_TOKEN` 放到 Vault 外令牌文件；插件不会索取或保存管理端密钥，也不会读取 Vault 内的令牌文件。
- **图片上传配合**：本插件不做上传器（日常用 [keepwonder/ezimage-obsidian](https://github.com/keepwonder/ezimage-obsidian)）。推荐开启 Upload Mode（Cloudflare R2，输出 `![]({{url}})`），并保持 `Formats to Keep Original` 包含 `gif`；不要在 `55-Blog/` 使用 Local Save Mode（`![[wikilink]]`）。如果 EzImage 用了 `s3.996288.xyz`、`photos.996288.xyz` 以外的新域名，需同步补到站点 `imagemeta.mjs` 与 `RemotePicture.astro`。
- 公开快照受最后一次站点构建影响：刚上传的照片要等下一次构建后才会出现在快照里。
- 卡片预览只消费轻量索引字段（标题/摘要/日期/封面/链接），完整卡片样式仍由站点构建期组件渲染。
- 嵌入内容在编辑态刻意不加载 iframe；阅读视图也只渲染安全预览，不自动播放外部媒体。
- 插件仅支持桌面端，不支持手机 Obsidian。

## 九、开发与测试

```bash
npm install --include=dev   # 若环境 NODE_ENV=production，需要显式 --include=dev
npm test                    # vitest：短代码契约、9 维筛选、卡片检索/防抖、XSS、缓存降级、模板 slug
npm run typecheck           # tsc --noEmit
npm run build               # esbuild 生成 main.js
```

源码结构：

```
src/
  main.ts               Plugin 入口/命令/阅读视图/Live Preview 接线
  shortcodes.ts         短代码解析、序列化（与 blog-sync 对齐）
  cards.ts              8 类轻量索引归一化/检索/分页
  photos.ts             photo-api 清单、9 维筛选、锁定选择
  templates.ts          文章 Frontmatter、slug、快捷插入模板
  data-source.ts        本机/远程/缓存三级降级
  cache.ts              缓存读写抽象
  live-preview.ts       CodeMirror 6 ViewPlugin/WidgetType
  preview.ts            预览模型（纯函数）
  preview-dom.ts        安全 DOM 渲染
  ui/                   Modal、设置页、创建文章弹窗
tests/                  vitest 单测（含 blog-sync 只读契约对拍）
```
