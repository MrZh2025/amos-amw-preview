// Bundle the extension into a single CommonJS file for VS Code / Windsurf.
const esbuild = require('esbuild');
const path = require('path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const options = {
    entryPoints: [path.join(__dirname, 'src', 'extension.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    outfile: path.join(__dirname, 'out', 'extension.js'),
    external: ['vscode'],
    sourcemap: !production,
    minify: production,
    logLevel: 'info'
};

(async () => {
    try {
        if (watch) {
            const ctx = await esbuild.context(options);
            await ctx.watch();
            console.log('[esbuild] watching for changes...');
        } else {
            await esbuild.build(options);
            console.log('[esbuild] build complete -> out/extension.js');
        }
    } catch (err) {
        console.error('[esbuild] build failed:', err);
        process.exit(1);
    }
})();
