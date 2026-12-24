/** 将预览模型渲染为安全 DOM（完全使用 createElement/textContent，不拼 innerHTML）。 */
import { sanitizeSafeUrl } from './security';
import {
    chunkGalleryPreviewRows,
    hostOf,
    photoMetaText,
    reelCounterText,
    shouldShowPhotosMore,
    type PhotosPreviewModel,
    type PreviewModel,
    type PreviewPhotoItem
} from './preview';

/** 兼容 Obsidian 的 el.empty() 与标准 DOM（无 empty() 时也能清空）。 */
export function clearElement(container: HTMLElement): void {
    const legacy = container as unknown as { empty?: () => void };
    if (typeof legacy.empty === 'function') {
        legacy.empty();
        return;
    }
    if (typeof container.replaceChildren === 'function') {
        container.replaceChildren();
        return;
    }
    while (container.firstChild) container.removeChild(container.firstChild);
    container.textContent = '';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function imageWithFallback(src: string | null | undefined, alt: string, className: string): HTMLElement {
    const wrap = el('div', `${className}-wrap`);
    const safe = sanitizeSafeUrl(src);
    if (!safe) {
        wrap.classList.add('is-missing');
        wrap.textContent = '图片地址不安全';
        return wrap;
    }
    const img = el('img', className);
    img.loading = 'lazy';
    img.alt = alt;
    img.src = safe;
    img.addEventListener('error', () => {
        img.remove();
        wrap.classList.add('is-missing');
        wrap.textContent = '图片加载失败';
    });
    wrap.appendChild(img);
    return wrap;
}

function badge(text: string, tone = ''): HTMLElement {
    return el('span', `abp-badge ${tone}`.trim(), text);
}

function linkButton(href: string, text: string): HTMLElement | null {
    const safe = sanitizeSafeUrl(href);
    if (!safe) return null;
    const anchor = el('a', 'abp-link', text);
    anchor.href = safe;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
}

export interface PreviewRenderOptions {
    /** 仅 card / photos / gallery 使用：在预览右上角渲染「编辑」按钮。 */
    onEdit?: () => void;
}

function previewEditButton(onEdit: () => void): HTMLButtonElement {
    const btn = el('button', 'abp-preview-edit-btn', '编辑');
    btn.type = 'button';
    btn.title = '修改此代码块';
    btn.setAttribute('aria-label', '编辑此短代码');
    btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        onEdit();
    });
    return btn;
}

/** 胶片条内直接放 <img>（不经外层 wrap），保证透明按钮宽度等于图片实际宽度、左右不露黑边。 */
function reelImg(src: string | undefined, alt: string, className: string): HTMLImageElement {
    const img = el('img', className);
    img.loading = 'lazy';
    img.alt = alt;
    const safe = sanitizeSafeUrl(src);
    if (safe) img.src = safe;
    return img;
}

function photoTitle(photo: PreviewPhotoItem): string {
    return photo.title || photo.caption || '';
}

/** photos 预览：与站点 PhotosBlock 同构的胶片横卷卡；figcaption 在卡片框外底部（外层 figure 底部）。 */
function renderPhotosFilmstrip(model: PhotosPreviewModel, container: HTMLElement): void {
    const figure = el('figure', 'abp-photos-figure');
    const card = el('div', 'abp-photos-card');
    figure.appendChild(card);

    if (model.photos.length > 0) {
        const stage = el('div', 'abp-reel-stage');
        const amb = reelImg(model.photos[0].thumbUrl, '', 'abp-reel-amb');
        amb.setAttribute('aria-hidden', 'true');
        const main = reelImg(model.photos[0].thumbUrl, photoTitle(model.photos[0]) || '照片', 'abp-reel-main');
        stage.appendChild(amb);
        stage.appendChild(main);

        // 预览仅做静态样式还原（首帧即可，无切图 JS 交互）；「编辑」按钮仍由外层原生保留
        stage.setAttribute('aria-label', `照片胶片舞台预览，共 ${model.photos.length} 张`);

        const firstMeta = photoMetaText(model.photos[0]);
        const bar = el('div', 'abp-reel-bar');
        bar.appendChild(el('span', 'abp-reel-title', photoTitle(model.photos[0])));
        const metaEl = el('span', 'abp-reel-meta');
        metaEl.appendChild(el('span', 'abp-reel-headline', firstMeta));
        metaEl.appendChild(el('span', 'abp-reel-count', reelCounterText(0, model.photos.length, Boolean(firstMeta))));
        bar.appendChild(metaEl);

        const strip = el('div', 'abp-reel-strip');
        strip.setAttribute('aria-label', '照片胶片条');
        model.photos.forEach((photo, index) => {
            const thumb = el('div', index === 0 ? 'abp-reel-thumb is-active' : 'abp-reel-thumb');
            thumb.title = photoTitle(photo) || `第 ${index + 1} 张`;
            thumb.appendChild(reelImg(photo.thumbUrl, photoTitle(photo) || `第 ${index + 1} 张`, 'abp-reel-thumb-img'));
            strip.appendChild(thumb);
        });

        if (shouldShowPhotosMore(model)) {
            const lastPhoto = model.photos[model.photos.length - 1] || model.photos[0];
            const more = el('div', 'abp-reel-more');
            more.setAttribute('aria-label', `查看全部照片（共 ${model.total} 张）`);
            const moreImg = reelImg(lastPhoto.thumbUrl, '', 'abp-reel-more-img');
            moreImg.setAttribute('aria-hidden', 'true');
            more.appendChild(moreImg);
            more.appendChild(el('span', 'abp-reel-more-label', '查看全部 →'));
            strip.appendChild(more);
        }

        card.appendChild(stage);
        card.appendChild(bar);
        card.appendChild(strip);
    } else {
        card.appendChild(el('p', 'abp-empty', '没有符合条件的公开照片'));
    }

    if (!model.ratingsAvailable || model.warning) {
        card.appendChild(el('p', 'abp-reel-note', !model.ratingsAvailable ? '评分数据暂不可用：已降级为无评分筛选' : model.warning));
    }

    container.appendChild(figure);
    // 介绍放在卡片框外底部（外层 figure 的直接子元素，位于卡片 div 之后）
    if (model.caption) {
        figure.appendChild(el('figcaption', 'abp-photos-caption', model.caption));
    }
}

export function renderPreviewModel(model: PreviewModel, container: HTMLElement, options: PreviewRenderOptions = {}): HTMLElement {
    clearElement(container);
    container.classList.add('abp-preview');
    container.setAttribute('data-preview-type', model.type);
    if (options.onEdit && (model.type === 'card' || model.type === 'photos' || model.type === 'gallery')) {
        container.appendChild(previewEditButton(options.onEdit));
    }

    if (model.type === 'gallery') {
        const figure = el('figure', 'abp-gallery-figure');
        const wrap = el('div', 'abp-gallery');
        for (const row of chunkGalleryPreviewRows(model.images)) {
            const rowEl = el('div', row.length === 1 ? 'abp-gallery-row abp-gallery-row--single' : 'abp-gallery-row');
            for (const image of row) {
                const item = el('div', 'abp-gallery-item');
                item.appendChild(imageWithFallback(image.src, image.alt || '图片', 'abp-gallery-img'));
                rowEl.appendChild(item);
            }
            wrap.appendChild(rowEl);
        }
        figure.appendChild(wrap);
        container.appendChild(figure);
        if (!model.images.length) container.appendChild(el('p', 'abp-empty', 'gallery：没有可用图片'));
        if (model.caption) figure.appendChild(el('figcaption', 'abp-gallery-caption', model.caption));
        return container;
    }

    if (model.type === 'photos') {
        renderPhotosFilmstrip(model, container);
        return container;
    }

    if (model.type === 'card') {
        const head = el('div', 'abp-card-head');
        head.appendChild(badge(model.kindLabel, `kind-${model.kind}`));
        head.appendChild(el('strong', 'abp-card-title', model.title));
        const dateText = model.date ? String(model.date).slice(0, 10) : '';
        if (dateText) head.appendChild(el('span', 'abp-card-date', dateText));
        container.appendChild(head);
        const body = el('div', 'abp-card-body');
        if (model.thumb) body.appendChild(imageWithFallback(model.thumb, model.title, 'abp-card-thumb'));
        const copy = el('div', 'abp-card-copy');
        copy.appendChild(el('p', 'abp-card-snippet', model.snippet || model.fallback));
        if (model.missing) copy.appendChild(el('p', 'abp-warning', `未在缓存中找到公开 ${model.kind} 条目，将使用 fallback 文本。`));
        const link = model.url ? linkButton(model.url, '打开链接') : null;
        if (link) copy.appendChild(link);
        body.appendChild(copy);
        container.appendChild(body);
        return container;
    }

    if (model.type === 'bookmark') {
        const wrap = el('div', 'abp-bookmark');
        if (model.thumbnail) wrap.appendChild(imageWithFallback(model.thumbnail, model.title, 'abp-bookmark-thumb'));
        const body = el('div', 'abp-bookmark-body');
        body.appendChild(el('strong', 'abp-bookmark-title', model.title));
        if (model.description) body.appendChild(el('p', 'abp-bookmark-desc', model.description));
        body.appendChild(el('span', 'abp-bookmark-host', hostOf(model.url)));
        const link = linkButton(model.url, '打开书签');
        if (link) body.appendChild(link);
        wrap.appendChild(body);
        container.appendChild(wrap);
        return container;
    }

    if (model.type === 'embed') {
        const wrap = el('div', 'abp-embed');
        wrap.appendChild(badge('嵌入内容', 'is-embed'));
        wrap.appendChild(el('strong', 'abp-embed-title', model.title));
        wrap.appendChild(el('span', 'abp-embed-host', hostOf(model.src)));
        const link = linkButton(model.src, '在浏览器打开');
        if (link) wrap.appendChild(link);
        wrap.appendChild(el('p', 'abp-hint', '编辑态不自动加载外部 iframe。'));
        container.appendChild(wrap);
        return container;
    }

    const wrap = el('div', 'abp-video');
    if (model.poster) wrap.appendChild(imageWithFallback(model.poster, '视频封面', 'abp-video-poster'));
    wrap.appendChild(badge('视频', 'is-video'));
    const link = linkButton(model.src, '打开视频');
    if (link) wrap.appendChild(link);
    container.appendChild(wrap);
    return container;
}
