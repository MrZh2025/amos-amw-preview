// Render an AmwModel into an SVG string.
//
// Coordinate system: AMOS uses inches; we multiply by `DPI` to get a sensible
// pixel viewbox.  We render shapes (o_type 1 = rectangle, o_type 2 = ellipse)
// first, then paths (o_type 4) on top of them, then labels on top of those —
// the order keeps text legible without resorting to z-ordering tricks.
//
// Paths come in two flavours:
//   * Single-headed arrow (regression / loading): `curvature == 0`, `obj1`
//     and `obj2` reference the endpoint shapes (1-based).  We draw a straight
//     line from `(originX, originY)` to `(termX, termY)` with an arrowhead at
//     the term end.
//   * Double-headed curve (covariance): `curvature != 0`.  We draw a cubic
//     Bezier whose control points are perpendicular to the chord by an offset
//     proportional to `curvature`, and add arrowheads at both ends.
//
// `value1` is rendered as a parameter label near `valuePosition` along the
// path. `label` / `longLabel` show variable names inside shapes.

import { AmwModel, AmwObject } from './types';
import { fillStyle, parseAmwColor, strokeStyle } from './color';

const DPI = 96;

interface BBox {
    x: number;
    y: number;
    w: number;
    h: number;
    cx: number;
    cy: number;
}

function bbox(obj: AmwObject): BBox {
    const x = Math.min(obj.originX, obj.termX) * DPI;
    const y = Math.min(obj.originY, obj.termY) * DPI;
    const w = Math.abs(obj.termX - obj.originX) * DPI;
    const h = Math.abs(obj.termY - obj.originY) * DPI;
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

/** Escape text for safe inclusion in SVG element bodies. */
function escapeXml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => {
        switch (c) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&apos;';
        }
        return c;
    });
}

/**
 * Public entry. Returns a self-contained `<svg>...</svg>` string.
 *
 * The SVG is sized to the page in `viewBox` coordinates but exported with
 * `width="100%" height="100%"` so the host webview controls actual pixel
 * dimensions (we apply pan/zoom via CSS transforms on the wrapper).
 */
export function renderSvg(model: AmwModel): string {
    const widthPx = model.settings.pageWidthIn * DPI;
    const heightPx = model.settings.pageHeightIn * DPI;

    const shapes: string[] = [];
    const paths: string[] = [];
    const labels: string[] = [];

    // Track content bounding box for auto-crop viewBox
    let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
    const expandBounds = (x: number, y: number, w: number, h: number) => {
        cMinX = Math.min(cMinX, x);
        cMinY = Math.min(cMinY, y);
        cMaxX = Math.max(cMaxX, x + w);
        cMaxY = Math.max(cMaxY, y + h);
    };

    // Lookup table: 1-based object index -> AmwObject (paths reference shapes
    // through `obj1` / `obj2` which are 1-based in the file format).
    const byOneBasedIndex = new Map<number, AmwObject>();
    model.objects.forEach((obj, idx) => byOneBasedIndex.set(idx + 1, obj));

    for (const obj of model.objects) {
        if (obj.invisiblePicture) continue;
        switch (obj.oType) {
            case 1: {
                const b = bbox(obj);
                expandBounds(b.x, b.y, b.w, b.h);
                const r = renderRectangle(obj);
                shapes.push(r.shape);
                if (r.label) labels.push(r.label);
                break;
            }
            case 2: {
                const b = bbox(obj);
                expandBounds(b.x, b.y, b.w, b.h);
                const r = renderEllipse(obj);
                shapes.push(r.shape);
                if (r.label) labels.push(r.label);
                break;
            }
            case 4:
            case 8: {
                const r = renderPath(obj, byOneBasedIndex);
                paths.push(r.shape);
                if (r.label) labels.push(r.label);
                break;
            }
            default: {
                // Unknown object type: render as a small dashed grey square so
                // the user notices and can report it back.
                const b = bbox(obj);
                shapes.push(
                    `<rect x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" ` +
                    `fill="none" stroke="#999" stroke-dasharray="4 2" stroke-width="0.75">` +
                    `<title>Unsupported o_type=${obj.oType} (object #${obj.index})</title></rect>`
                );
            }
        }
    }

    const defs = `
    <defs>
        <!-- Solid filled arrowhead matching AMOS classic style -->
        <marker id="amwArrow" viewBox="0 0 11 11" refX="10" refY="5.5" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="strokeWidth">
            <path d="M0,0 L11,5.5 L0,11 Z" fill="context-stroke" stroke="none"/>
        </marker>
        <marker id="amwArrowBoth" viewBox="0 0 11 11" refX="10" refY="5.5" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="strokeWidth">
            <path d="M0,0 L11,5.5 L0,11 Z" fill="context-stroke" stroke="none"/>
        </marker>
    </defs>`;

    // Page background rect (white canvas, AMOS-style).
    const page = `<rect x="0" y="0" width="${widthPx}" height="${heightPx}" fill="#FFFFFF" stroke="#D0D4DA" stroke-width="0.5" rx="1" ry="1"/>`;

    // Auto-crop viewBox to content bounding box with padding
    const PAD = 20;
    let vbX: number, vbY: number, vbW: number, vbH: number;
    if (isFinite(cMinX) && cMaxX > cMinX) {
        vbX = Math.max(0, cMinX - PAD);
        vbY = Math.max(0, cMinY - PAD);
        vbW = Math.min(widthPx  - vbX, (cMaxX - cMinX) + PAD * 2);
        vbH = Math.min(heightPx - vbY, (cMaxY - cMinY) + PAD * 2);
    } else {
        vbX = 0; vbY = 0; vbW = widthPx; vbH = heightPx;
    }

    const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%" shape-rendering="geometricPrecision" text-rendering="optimizeLegibility">`,
        defs,
        page,
        ...shapes,
        ...paths,
        ...labels,
        `</svg>`
    ].join('\n');

    return svg;
}

interface Rendered {
    shape: string;
    label?: string;
}

function renderRectangle(obj: AmwObject): Rendered {
    const b = bbox(obj);
    const fill = parseAmwColor(obj.fillColor);
    const border = parseAmwColor(obj.borderColor);
    const strokeWidth = obj.penWidth > 0 ? obj.penWidth : 4;
    const shape = `<rect x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" ` +
        `rx="2" ry="2" ` +
        `style="${fillStyle(fill)};${strokeStyle(border, strokeWidth)}">` +
        titleTooltip(obj) +
        `</rect>`;
    return { shape, label: renderShapeLabel(obj, b) };
}

function renderEllipse(obj: AmwObject): Rendered {
    const b = bbox(obj);
    const fill = parseAmwColor(obj.fillColor);
    const border = parseAmwColor(obj.borderColor);
    const strokeWidth = obj.penWidth > 0 ? obj.penWidth : 4;
    const rx = b.w / 2;
    const ry = b.h / 2;
    const shape = `<ellipse cx="${b.cx.toFixed(2)}" cy="${b.cy.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" ` +
        `style="${fillStyle(fill)};${strokeStyle(border, strokeWidth)}">` +
        titleTooltip(obj) +
        `</ellipse>`;
    return { shape, label: renderShapeLabel(obj, b) };
}

function renderShapeLabel(obj: AmwObject, b: BBox): string | undefined {
    if (obj.invisibleName) return undefined;
    const text = obj.label || obj.longLabel;
    if (!text) return undefined;
    const color = parseAmwColor(obj.textColor);

    // Scale font to fill ~90% of shape height for maximum legibility
    const isChinese = /[一-鿿]/.test(text);
    const charW = isChinese ? 1.0 : 0.6;
    const maxH = b.h * 0.75;  // 75% of shape height, matching AMOS proportions
    const maxW = b.w * 0.90;
    let fontSize = maxH;
    const textW = text.length * charW * fontSize;
    if (textW > maxW) {
        fontSize = maxW / (text.length * charW);
    }
    fontSize = Math.max(fontSize, 14);

    const weight = 'bold';  // always bold for legibility
    const styleAttr = obj.pFontItalic ? 'italic' : 'normal';
    return `<text x="${b.cx.toFixed(2)}" y="${b.cy.toFixed(2)}" text-anchor="middle" dominant-baseline="central" ` +
        `font-size="${fontSize.toFixed(1)}" font-family="Microsoft YaHei, SimHei, Arial, sans-serif" ` +
        `font-weight="${weight}" font-style="${styleAttr}" ` +
        `fill="${color.hex}" fill-opacity="${color.opacity.toFixed(3)}">` +
        escapeXml(text) +
        `</text>`;
}

function offsetToward(from: {x:number,y:number}, toward: {x:number,y:number}, dist: number): {x:number,y:number} {
    const dx = toward.x - from.x;
    const dy = toward.y - from.y;
    const len = Math.sqrt(dx*dx + dy*dy);
    if (len < 1) return from;
    return { x: from.x + dx/len * dist, y: from.y + dy/len * dist };
}

function renderPath(obj: AmwObject, byIndex: Map<number, AmwObject>): Rendered {
    // Resolve the actual endpoints. AMOS stores raw origin/term coordinates,
    // but for visual correctness we prefer to compute the intersection with
    // the boundaries of obj1 / obj2 when both references are present.
    const p1Raw = { x: obj.originX * DPI, y: obj.originY * DPI };
    const p2Raw = { x: obj.termX * DPI, y: obj.termY * DPI };

    const src = obj.obj1 > 0 ? byIndex.get(obj.obj1) : undefined;
    const dst = obj.obj2 > 0 ? byIndex.get(obj.obj2) : undefined;

    const srcCenter = src ? centerOf(src) : p1Raw;
    const dstCenter = dst ? centerOf(dst) : p2Raw;

    // Clip from each center toward the other through the shape boundary if
    // we know the shape; otherwise use the raw coordinates from the file.
    // Add a small gap so the arrow doesn't touch the shape edge.
    const ARROW_GAP = 15;
    const p1 = src ? offsetToward(clipBoundary(src, dstCenter), dstCenter, ARROW_GAP) : p1Raw;
    const p2 = dst ? offsetToward(clipBoundary(dst, srcCenter), srcCenter, ARROW_GAP) : p2Raw;

    const border = parseAmwColor(obj.borderColor || obj.fillColor);
    const strokeW = obj.penWidth > 0 ? obj.penWidth : 3;
    const isCovariance = Math.abs(obj.curvature) > 1e-6;

    let d: string;
    let labelPos: { x: number; y: number };
    if (isCovariance) {
        // Cubic Bezier curve with control points offset perpendicular to the
        // chord by an amount proportional to `curvature`.  `curvature` is in
        // inches per AMOS conventions, so multiply by DPI.
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const off = obj.curvature * DPI;
        const c1 = { x: p1.x + dx * 0.25 + nx * off, y: p1.y + dy * 0.25 + ny * off };
        const c2 = { x: p1.x + dx * 0.75 + nx * off, y: p1.y + dy * 0.75 + ny * off };
        d = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)}, ${c2.x.toFixed(2)} ${c2.y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
        // Approximate label position halfway along the curve, offset toward
        // the bulge.
        const mid = { x: (p1.x + p2.x) / 2 + nx * off * 0.75, y: (p1.y + p2.y) / 2 + ny * off * 0.75 };
        labelPos = mid;
    } else {
        d = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
        const t = clamp01(obj.valuePosition || 0.5);
        labelPos = { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
    }

    const markerAttrs = isCovariance
        ? `marker-start="url(#amwArrowBoth)" marker-end="url(#amwArrowBoth)"`
        : `marker-end="url(#amwArrow)"`;

    const shape = `<path d="${d}" fill="none" ${markerAttrs} style="${strokeStyle(border, strokeW)}">` +
        titleTooltip(obj) +
        `</path>`;

    let label: string | undefined;
    if (!obj.invisibleParameters && obj.value1) {
        const color = parseAmwColor(obj.parameterColor || obj.textColor);
        const fontSize = (obj.ppFontSize > 0 ? obj.ppFontSize : 24) * (DPI / 96);
        const weight = 'bold';
        const styleAttr = obj.ppFontItalic ? 'italic' : 'normal';
        // Nudge the label above the line (no background, AMOS-style).
        const dy = -fontSize * 0.35;
        const textY = labelPos.y + dy;
        const txt = `<text x="${labelPos.x.toFixed(2)}" y="${textY.toFixed(2)}" text-anchor="middle" dominant-baseline="auto" ` +
            `font-size="${fontSize.toFixed(1)}" font-family="Microsoft YaHei, SimHei, Arial, sans-serif" ` +
            `font-weight="${weight}" font-style="${styleAttr}" ` +
            `fill="${color.hex}" fill-opacity="${color.opacity.toFixed(3)}">` +
            escapeXml(obj.value1) +
            `</text>`;
        label = txt;
    }

    return { shape, label };
}

function centerOf(obj: AmwObject): { x: number; y: number } {
    const b = bbox(obj);
    return { x: b.cx, y: b.cy };
}

/**
 * Clip the line from the centre of `obj` toward `toward` so the endpoint
 * lies on the shape boundary (rectangle for o_type=1, ellipse for o_type=2).
 * For unknown shapes we just return the centre.
 */
function clipBoundary(obj: AmwObject, toward: { x: number; y: number }): { x: number; y: number } {
    const b = bbox(obj);
    const cx = b.cx;
    const cy = b.cy;
    const dx = toward.x - cx;
    const dy = toward.y - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };

    if (obj.oType === 2) {
        // Ellipse: parametric (cx + rx*cos t, cy + ry*sin t).  Solve for the
        // boundary along the ray (dx, dy).
        const rx = b.w / 2 || 1;
        const ry = b.h / 2 || 1;
        // Normalise the ray to ellipse-local space, intersect the unit
        // circle, then map back.
        const ux = dx / rx;
        const uy = dy / ry;
        const len = Math.hypot(ux, uy) || 1;
        const t = 1 / len;
        return { x: cx + dx * t, y: cy + dy * t };
    }

    // Default: rectangle.  Find the line/rect intersection on the side the
    // ray exits through.
    const halfW = b.w / 2 || 1;
    const halfH = b.h / 2 || 1;
    const scaleX = dx === 0 ? Infinity : halfW / Math.abs(dx);
    const scaleY = dy === 0 ? Infinity : halfH / Math.abs(dy);
    const t = Math.min(scaleX, scaleY);
    return { x: cx + dx * t, y: cy + dy * t };
}

function clamp01(v: number): number {
    if (!Number.isFinite(v)) return 0.5;
    if (v < 0) return 0;
    if (v > 1) return 1;
    return v;
}

function titleTooltip(obj: AmwObject): string {
    const parts: string[] = [];
    parts.push(`#${obj.index} (o_type=${obj.oType})`);
    if (obj.label) parts.push(`label=${obj.label}`);
    if (obj.value1) parts.push(`value1=${obj.value1}`);
    if (obj.value2) parts.push(`value2=${obj.value2}`);
    if (obj.longLabel) parts.push(`longLabel=${obj.longLabel}`);
    return `<title>${escapeXml(parts.join(' | '))}</title>`;
}
