import esbuild from 'esbuild';

const production = process.argv.includes('production');
const context = await esbuild.context({
    entryPoints: ['src/main.ts'],
    bundle: true,
    external: [
        'obsidian',
        'electron',
        '@codemirror/state',
        '@codemirror/view',
        '@codemirror/language',
        '@codemirror/commands',
        '@codemirror/search'
    ],
    format: 'cjs',
    platform: 'node',
    target: 'es2018',
    logLevel: 'info',
    sourcemap: production ? false : 'inline',
    minify: production,
    treeShaking: true,
    outfile: 'main.js'
});

if (production) {
    await context.rebuild();
    await context.dispose();
} else {
    await context.watch();
}
