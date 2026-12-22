/** 本机路径工具：~ 展开、Vault 边界判断、Vault 外令牌文件解析。 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function expandHome(pathText: string, home: string = homedir()): string {
    const text = String(pathText ?? '').trim();
    if (text === '~') return home;
    if (text.startsWith('~/') || text.startsWith('~\\')) return join(home, text.slice(2));
    return text;
}

/** candidate 是否位于 base 目录内（含 base 自身）；用 path.relative 避免 /vault 与 /vault-other 前缀碰撞。 */
export function isPathInside(candidate: string, base: string): boolean {
    const rel = relative(resolve(base), resolve(candidate));
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** 尽量解析符号链接；路径不存在时对最近存在的父目录做 realpath 再拼回剩余部分。 */
async function canonicalPath(target: string): Promise<string> {
    const resolved = resolve(target);
    try {
        return await fs.realpath(resolved);
    } catch {
        const parent = dirname(resolved);
        if (parent === resolved) return resolved;
        const canonicalParent = await canonicalPath(parent);
        return join(canonicalParent, resolved.slice(parent.length + 1));
    }
}

export interface ExternalFilePathResult {
    /** 允许读取的规范化路径；被拒绝或未配置时为空串。 */
    path: string;
    /** 非敏感提示（不含令牌内容）；无问题时为空串。 */
    error: string;
}

/**
 * 解析只读令牌等本机文件路径：相对路径按 Vault 根解析，但解析后（含符号链接）落在 Vault 内的一律拒绝。
 */
export async function resolveExternalFilePath(
    pathText: string,
    options: { vaultBase: string; home?: string }
): Promise<ExternalFilePathResult> {
    const text = String(pathText ?? '').trim();
    if (!text) return { path: '', error: '' };
    const expanded = expandHome(text, options.home).replace(/\\/g, '/');
    const target = isAbsolute(expanded) ? expanded : resolve(options.vaultBase, expanded);
    const [canonicalTarget, canonicalBase] = await Promise.all([canonicalPath(target), canonicalPath(options.vaultBase)]);
    if (isPathInside(canonicalTarget, canonicalBase)) {
        return {
            path: '',
            error: '令牌文件不能位于 Vault 目录内：请放到 Vault 外的本机路径（默认 ~/.astro-blog-publisher.json）。'
        };
    }
    return { path: canonicalTarget, error: '' };
}
