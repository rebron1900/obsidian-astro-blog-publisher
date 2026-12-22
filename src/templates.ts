/** 文章 Frontmatter 模板与快捷插入片段。 */

function pad2(value: number): string {
    return String(value).padStart(2, '0');
}

/** 东八区墙上时间（不依赖运行机器本地时区）。 */
export function beijingParts(date: Date = new Date()): { date: string; time: string; iso: string; compact: string } {
    const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    const dateText = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
    const timeText = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
    return {
        date: dateText,
        time: timeText,
        iso: `${dateText}T${timeText}+08:00`,
        compact: `${shifted.getUTCFullYear()}${pad2(shifted.getUTCMonth() + 1)}${pad2(shifted.getUTCDate())}-${pad2(shifted.getUTCHours())}${pad2(shifted.getUTCMinutes())}${pad2(shifted.getUTCSeconds())}`
    };
}

function fnv1a(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/** 生成 ASCII slug：英文标题转连字符；纯中文/空标题用时间 + 短哈希兜底。 */
export function slugifyTitle(title: string, date: Date = new Date()): string {
    const parts = beijingParts(date);
    const ascii = String(title ?? '')
        .normalize('NFKD')
        .replace(/[^\x00-\x7F]/g, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 72)
        .replace(/-+$/g, '');
    if (ascii.length >= 2) return ascii;
    return `post-${parts.compact}-${fnv1a(String(title ?? ''))}`;
}

function yamlString(value: string): string {
    return JSON.stringify(String(value));
}

export interface ArticleTemplateOptions {
    title: string;
    slug?: string;
    date?: Date;
    status?: 'draft' | 'published';
    tags?: string[];
    places?: string[];
    albums?: string[];
    fullwidth?: boolean;
    featureImage?: string;
    excerpt?: string;
}

function yamlArray(values: string[] | undefined): string {
    const list = (values ?? []).map((value) => String(value).trim()).filter(Boolean);
    return list.length ? `[${list.map(yamlString).join(', ')}]` : '[]';
}

/** 新建博客文章模板（frontmatter + 正文标题占位）。 */
export function buildArticleTemplate(options: ArticleTemplateOptions): string {
    const now = options.date ?? new Date();
    const iso = beijingParts(now).iso;
    const title = options.title.trim() || '未命名文章';
    const slug = (options.slug ?? '').trim() || slugifyTitle(title, now);
    const status = options.status === 'published' ? 'published' : 'draft';
    const lines = [
        '---',
        `title: ${yamlString(title)}`,
        `slug: ${yamlString(slug)}`,
        `published_at: ${yamlString(iso)}`,
        `updated_at: ${yamlString(iso)}`,
        `status: ${status}`,
        `tags: ${yamlArray(options.tags)}`,
        `places: ${yamlArray(options.places)}`,
        `albums: ${yamlArray(options.albums)}`,
        `fullwidth: ${options.fullwidth ? 'true' : 'false'}`,
        `feature_image: ${yamlString(options.featureImage ?? '')}`,
        `excerpt: ${yamlString(options.excerpt ?? '')}`,
        '---',
        '',
        `# ${title}`,
        '',
        ''
    ];
    return lines.join('\n');
}

export const INSERT_TEMPLATES = {
    gallery: '```gallery\nhttps://cdn.1900.live/替换为图片地址-1.jpg | 图片说明一\nhttps://cdn.1900.live/替换为图片地址-2.jpg | 图片说明二\n```',
    photos: '```photos\nlimit: 12\n```',
    card: '```card\nkind: "post"\nid: "替换为公开卡片 id"\n```',
    bookmark: '```bookmark\nurl: "https://example.com"\ntitle: "链接标题"\ndescription: "链接描述"\n```',
    embed: '```embed\nsrc: "https://player.bilibili.com/player.html?bvid=BV..."\ntitle: "嵌入视频"\n```',
    video: '```video\nsrc: "https://s3.996288.xyz/替换为视频地址.mp4"\nposter: "https://s3.996288.xyz/替换为封面.jpg"\n```',
    infoCallout: '> [!info] 提示\n> 在这里写提示内容。',
    faqCallout: '> [!faq]- 折叠标题\n> 折叠内容。',
    image: '![图片说明](https://cdn.1900.live/替换为图片地址.jpg "可选图注")\n\n*可选图注*',
    imageWide: '![宽图说明](https://cdn.1900.live/替换为宽图地址.jpg) <!-- wide -->\n\n*可选图注*'
} as const;

export type InsertTemplateKey = keyof typeof INSERT_TEMPLATES;
