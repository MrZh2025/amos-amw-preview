# AMOS Path Diagram Preview

Render IBM SPSS **AMOS** structural-equation-model files (`.amw`) as inline diagrams inside Windsurf / VS Code.

- Rectangles = observed variables
- Ellipses = latent variables and error / disturbance terms (`F1`, `e1`, …)
- Single-headed arrows = regression paths / factor loadings (with parameter labels like `1`)
- Double-headed curves = covariances
- Colors, font sizes, fills and pen widths are read straight from the `.amw` file so the look stays faithful to AMOS Graphics.

## Install in Windsurf

1. Download / build `amos-amw-preview-0.1.0.vsix` (see "Build from source" below).
2. In Windsurf open the **Extensions** sidebar.
3. Click the `...` menu in the top-right → **Install from VSIX…**.
4. Select `amos-amw-preview-0.1.0.vsix`.
5. Reload the window when prompted.

## Use it

- **Double-click any `.amw` file in the Explorer** → it opens directly as a rendered diagram.
- If you want the source text instead, right-click the file → **Open With…** → **Text Editor**.
- For a side-by-side preview (similar to the Markdown preview), open the source first, then run from the Command Palette:
  - `AMOS: Open Preview to the Side`
- Inside the preview:
  - Mouse wheel = zoom toward cursor
  - Click & drag = pan
  - Double-click empty space = reset to 100 %
  - Toolbar buttons: `−`, zoom %, `+`, `Reset`, `Fit`
  - Keyboard: `Ctrl/Cmd + + / − / 0`
- Debug command: `AMOS: Show Parsed Model (JSON)` prints the parsed structure (sections, objects, fields) as JSON for troubleshooting.

## Supported / limitations

| Aspect | Status |
|---|---|
| AMOS file version | Tested against version `2600` (AMOS 26) |
| Rectangles (`o_type=1`) — observed variables | ✅ |
| Ellipses (`o_type=2`) — latent / error / disturbance | ✅ |
| Paths (`o_type=4`) — single-headed regression arrows | ✅ |
| Covariance arcs (`curvature != 0`) — double-headed curves | ✅ (Bezier approximation) |
| Parameter labels (`value1`, e.g. `"1"` for fixed loading) | ✅ |
| AMOS standardised estimate values | ❌ — `.amw` only stores the model, not the run results |
| `.bk1` backup files | ❌ in v0.1 (same format; add `"*.bk1"` to `selector` in `package.json` to enable) |
| PNG / SVG export | ❌ in v0.1 (the diagram is a live SVG; you can right-click the page in DevTools to copy it) |

If a shape renders as a grey dashed box, the file contains an `o_type` this version does not yet understand — please share the file so the mapping table can be extended.

## Build from source

Prerequisites: Node.js 18+.

```powershell
cd C:\Users\19437\windsurf-plugins\amos-amw-preview
npm install
npm run build       # bundles src/ -> out/extension.js via esbuild
npm run package     # bundles + runs vsce package -> amos-amw-preview-0.1.0.vsix
```

`out/extension.js` is the bundled CommonJS entry that VS Code loads.

## File format notes (for hackers)

`.amw` is UTF-16 LE text with `CRLF` line endings, organised into named sections:

| Section | Purpose |
|---|---|
| `!@!pr` … `endpr` | Display defaults: page size, fonts, fill/border colors (`#AARRGGBB`) |
| `!@!dollar` … `EndDollar` | Analysis options |
| `!@!at` | Attribute schema: 43 `name,type` rows that define each object's fields |
| `!@!ob` | Object list: count + `count × 43` value lines |
| `!@!version` | AMOS version, e.g. `2600` |
| `!@!ti`, `!@!ng`, `!@!da`, `!@!tx`, `!@!db*`, `!@!gn` | Title, group count, dates, text labels, data binding, group names |

Per-object key fields the renderer relies on:

| Field | Meaning |
|---|---|
| `o_type` | 1 = rectangle, 2 = ellipse, 4 = path |
| `originx/y, termx/y` | Bounding box (inches) for shapes, endpoints for paths |
| `obj1, obj2` | 1-based object indices the path connects |
| `label, longlabel` | Variable label drawn inside a shape |
| `value1` | Parameter label drawn on a path (e.g. `1` for a fixed loading) |
| `curvature` | Nonzero → covariance arc; magnitude = bulge offset in inches |
| `fillcolor, bordercolor, textcolor, parametercolor` | `#AARRGGBB` strings |
| `p_fontsize, pp_fontsize, p_fontbold, ...` | Font controls |

See `src/parser.ts` and `src/renderer.ts` for the full mapping.

## License

MIT — see the bundled `LICENSE` file.
