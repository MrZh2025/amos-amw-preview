// Offline render harness: parse a .amw file and write out the SVG so we can
// preview it in a browser without booting Windsurf.
//
// Usage:
//   node scripts/render-test.js "<path to .amw>" [output.html]
//
// Bundles the extension into out/extension.js first; we then re-require the
// parser + renderer through a tiny wrapper that re-exports them.

const fs = require('fs');
const path = require('path');

// We can't easily import from the bundled extension because it imports
// 'vscode'. Use ts-node-less approach: require the .ts source through a
// freshly-built CJS wrapper that esbuild can produce for us, or just
// transpile inline with esbuild's transformSync.
const esbuild = require('esbuild');

function loadModule(srcPath) {
    const src = fs.readFileSync(srcPath, 'utf8');
    const result = esbuild.transformSync(src, {
        loader: 'ts',
        format: 'cjs',
        target: 'node18',
        sourcemap: 'inline'
    });
    const m = { exports: {} };
    const require2 = (id) => {
        if (id.startsWith('.')) {
            const resolved = require.resolve(path.resolve(path.dirname(srcPath), id) + (id.endsWith('.ts') ? '' : '.ts'));
            return loadModule(resolved);
        }
        return require(id);
    };
    const fn = new Function('module', 'exports', 'require', '__dirname', '__filename', result.code);
    fn(m, m.exports, require2, path.dirname(srcPath), srcPath);
    return m.exports;
}

const root = path.resolve(__dirname, '..');
const parser = loadModule(path.join(root, 'src', 'parser.ts'));
const renderer = loadModule(path.join(root, 'src', 'renderer.ts'));

const argv = process.argv.slice(2);
if (argv.length < 1) {
    console.error('Usage: node scripts/render-test.js <path to .amw> [output.html]');
    process.exit(2);
}
const inputPath = argv[0];
const outputPath = argv[1] || path.join(root, 'samples', 'render-test.html');

console.log('Reading', inputPath);
const buffer = fs.readFileSync(inputPath);
const model = parser.parseAmw(buffer);
console.log('Parsed model:');
console.log('  version :', JSON.stringify(model.version));
console.log('  title   :', JSON.stringify(model.title));
console.log('  page    :', model.settings.pageWidthIn + 'in x ' + model.settings.pageHeightIn + 'in');
console.log('  schema  :', model.schema.length, 'fields');
console.log('  objects :', model.objects.length);

const tally = new Map();
for (const obj of model.objects) {
    tally.set(obj.oType, (tally.get(obj.oType) || 0) + 1);
}
console.log('  o_type tally:');
for (const [k, v] of [...tally.entries()].sort((a, b) => a[0] - b[0])) {
    console.log('    o_type=' + k + ' -> ' + v);
}

const svg = renderer.renderSvg(model);
const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>AMW render test</title>
<style>
    body { margin:0; background:#1e1e1e; color:#ccc; font-family: Segoe UI, sans-serif; }
    .info { padding: 10px 16px; border-bottom: 1px solid #333; font-size: 13px; }
    .stage { padding: 16px; text-align: center; background: #2b2b2b; }
    .stage svg { background:#fff; box-shadow: 0 2px 12px rgba(0,0,0,0.4); max-width: 100%; height: auto; }
</style></head>
<body>
    <div class="info">
        <b>${path.basename(inputPath)}</b> &middot; ${model.objects.length} objects &middot;
        page ${model.settings.pageWidthIn}in &times; ${model.settings.pageHeightIn}in &middot;
        AMOS v${model.version}
    </div>
    <div class="stage">${svg}</div>
</body></html>`;
fs.writeFileSync(outputPath, html, 'utf8');
console.log('Wrote', outputPath);
