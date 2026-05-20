// Automatically assign (x, y, w, h) coordinates (in inches) to each variable
// in a ParsedModel, producing a nicely layered path-diagram layout.
//
// Algorithm
// ---------
//   1. Build a DAG from the single-headed (regression) paths only.
//   2. Assign column numbers using Kahn's BFS topological sort:
//        column 0 = pure exogenous variables (no incoming edges)
//        column k = maximum shortest path length from any root
//   3. Within each column, distribute nodes vertically with equal spacing.
//   4. Bidirectional-only nodes (not in the DAG) are placed in column 0.
//
// Page assumptions
//   Page  : 8.5 × 11 inches (US Letter, landscape-style content area)
//   Margin: 0.75 in each side
//   Rect  : 0.50 × 0.35 in  (observed variables)
//   Ellipse: 0.65 × 0.35 in  (latent variables)
//   Col gap: 0.40 in between columns
//   Row gap: 0.35 in between rows

import { ParsedModel, ParsedVariable, ParsedPath } from './textParser';

export interface NodeLayout {
    name: string;
    isLatent: boolean;
    /** Top-left corner in inches. */
    x: number;
    y: number;
    /** Width in inches. */
    w: number;
    /** Height in inches. */
    h: number;
}

export interface LayoutResult {
    nodes: Map<string, NodeLayout>;
    pageWidthIn: number;
    pageHeightIn: number;
}

const PAGE_W   = 22.0;   // landscape (auto-cropped by viewBox)
const PAGE_H   = 17.0;
const MARGIN   = 0.80;

// ── Structural variable shapes ─────────────────────────────────────────
// Compact shapes that tightly wrap text — matching AMOS Image 2 style.
const STRUCT_RECT_MIN_W = 0.32;
const STRUCT_RECT_MAX_W = 0.60;
const STRUCT_ELLIP_MIN_W = 1.00;
const STRUCT_ELLIP_MAX_W = 1.60;
const NODE_H   = 0.25;
const COL_GAP  = 2.00;    // horizontal gap between latent columns
const ROW_GAP  = 1.20;    // vertical gap between structural vars

// CFA indicator shapes
const IND_MIN_W = 0.32;
const IND_MAX_W = 0.50;
const H_IND     = 0.20;
const IND_ROW   = 0.50;   // vertical gap between stacked indicators
const IND_GROUP = 1.00;   // gap between indicator groups
const IND_GAP   = 1.20;   // horizontal gap from indicators to latent (right/top)
const IND_L_GAP = 1.80;   // horizontal gap left side only (longer path lines)

// Error-term / disturbance ellipse dimensions
const ERR_W    = 0.18;
const ERR_H    = 0.18;
const ERR_GAP  = 0.70;    // gap between error circle and its parent

function isCjkLabel(name: string): boolean {
    return /[\u4E00-\u9FFF]/.test(name);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function estimateLabelWidthIn(name: string): number {
    const unit = isCjkLabel(name) ? 0.18 : 0.08;
    return name.length * unit;
}

function structuralWidth(name: string, isLatent: boolean): number {
    const min = isLatent ? STRUCT_ELLIP_MIN_W : STRUCT_RECT_MIN_W;
    const max = isLatent ? STRUCT_ELLIP_MAX_W : STRUCT_RECT_MAX_W;
    const padding = isLatent ? 0.24 : 0.20;
    return clamp(estimateLabelWidthIn(name) + padding, min, max);
}

function indicatorWidth(name: string): number {
    return clamp(estimateLabelWidthIn(name) + 0.16, IND_MIN_W, IND_MAX_W);
}

/**
 * Auto-add error terms (for endogenous OBSERVED variables) and disturbance
 * terms (for endogenous LATENT variables).  Mutates `model` in-place and
 * returns a Map<termName → targetVariableName> for downstream positioning.
 */
function addErrorTerms(model: ParsedModel): Map<string, string> {
    const errorMap = new Map<string, string>(); // termName → targetName

    // Collect variables that have at least one incoming regression path
    const hasIncoming = new Set<string>();
    for (const p of model.paths) {
        if (!p.bidirectional) hasIncoming.add(p.to);
    }

    let eCount = 0; // error term counter  (e1, e2, ...)
    let dCount = 0; // disturbance counter (d1, d2, ...)

    for (const [name, info] of model.variables) {
        if (!hasIncoming.has(name)) continue; // exogenous: no term needed

        let termName: string;
        if (info.isLatent) {
            // Disturbance term for endogenous latent variable
            do { termName = `d${++dCount}`; } while (model.variables.has(termName));
        } else {
            // Error term for endogenous observed variable
            do { termName = `e${++eCount}`; } while (model.variables.has(termName));
        }

        const termVar: ParsedVariable = { name: termName, isLatent: true };
        model.variables.set(termName, termVar);
        model.paths.push({ from: termName, to: name, bidirectional: false });
        errorMap.set(termName, name);
    }

    return errorMap;
}

export function layoutModel(model: ParsedModel): LayoutResult {
    const { variables, paths, indicatorGroups } = model;

    // ── 0a. Collect indicator variable names (all indicators across all groups) ─
    const allIndicators = new Set<string>();
    for (const inds of indicatorGroups.values()) {
        for (const ind of inds) allIndicators.add(ind);
    }

    // ── 0b. Inject error terms before computing layout ──────────────────────
    const errorTermMap   = addErrorTerms(model);    // mutates model (adds e1, e2, ...)
    const errorTermNames = new Set(errorTermMap.keys());

    // ── 0c. Structural variables: everything that is NOT an indicator and NOT
    //        an error term. These get the topological-sort layout.
    const structVarNames = Array.from(variables.keys()).filter(
        v => !allIndicators.has(v) && !errorTermNames.has(v)
    );

    if (structVarNames.length === 0) {
        return { nodes: new Map(), pageWidthIn: PAGE_W, pageHeightIn: PAGE_H };
    }

    // ── 1. Build directed adjacency for STRUCTURAL paths only ──────────────
    //       (skip measurement paths: latent → indicator)
    const inDegree  = new Map<string, number>();
    const outEdges  = new Map<string, Set<string>>();

    for (const v of structVarNames) {
        inDegree.set(v, 0);
        outEdges.set(v, new Set());
    }

    for (const p of paths) {
        if (p.bidirectional) continue;
        if (allIndicators.has(p.to)) continue;     // skip measurement paths
        if (errorTermNames.has(p.from)) continue;  // skip error-term paths
        if (!structVarNames.includes(p.from)) continue;
        if (!structVarNames.includes(p.to))   continue;

        outEdges.get(p.from)!.add(p.to);
        inDegree.set(p.to, (inDegree.get(p.to) ?? 0) + 1);
    }

    // ── 2. Kahn's BFS to assign structural column (layer) ─────────────────
    const columns = new Map<string, number>();
    const tempDeg = new Map(inDegree);
    const queue: string[] = [];

    for (const v of structVarNames) {
        if ((tempDeg.get(v) ?? 0) === 0) {
            queue.push(v);
            columns.set(v, 0);
        }
    }

    let qi = 0;
    while (qi < queue.length) {
        const v = queue[qi++];
        const col = columns.get(v) ?? 0;
        for (const nb of outEdges.get(v) ?? []) {
            const newCol = Math.max(columns.get(nb) ?? 0, col + 1);
            columns.set(nb, newCol);
            const newDeg = (tempDeg.get(nb) ?? 1) - 1;
            tempDeg.set(nb, newDeg);
            if (newDeg <= 0) queue.push(nb);
        }
    }

    for (const v of structVarNames) {
        if (!columns.has(v)) columns.set(v, 0);
    }

    // ── 3. Group structural variables by column ────────────────────────────
    const colGroups = new Map<number, string[]>();
    for (const [v, c] of columns) {
        if (!colGroups.has(c)) colGroups.set(c, []);
        colGroups.get(c)!.push(v);
    }

    const maxStructCol = Math.max(...Array.from(colGroups.keys()));
    const numStructCols = maxStructCol + 1;

    const structColWidths: number[] = [];
    for (let c = 0; c < numStructCols; c++) {
        const names = colGroups.get(c) ?? [];
        let maxW = STRUCT_ELLIP_MIN_W;
        for (const name of names) {
            const info = variables.get(name);
            const w = structuralWidth(name, info?.isLatent ?? false);
            maxW = Math.max(maxW, w);
        }
        structColWidths.push(maxW);
    }

    const indicatorWidths = new Map<string, number>();
    for (const name of allIndicators) {
        indicatorWidths.set(name, indicatorWidth(name));
    }

    // ── 4. Determine indicator column positions ────────────────────────────
    // col 0 → LEFT, 0 < col < maxStructCol → TOP (mediators), col === maxStructCol → RIGHT
    // (if only 1 structural col: all LEFT; if 2 cols: LEFT + RIGHT, no TOP)

    const hasLeftIndicators  = Array.from(indicatorGroups.keys()).some(
        n => (columns.get(n) ?? 0) === 0
    );
    const hasTopIndicators   = maxStructCol >= 2 && Array.from(indicatorGroups.keys()).some(
        n => { const c = columns.get(n) ?? 0; return c > 0 && c < maxStructCol; }
    );
    const hasRightIndicators = maxStructCol >= 1 && Array.from(indicatorGroups.keys()).some(
        n => (columns.get(n) ?? 0) === maxStructCol
    );

    // ── 5. Compute x positions for ALL columns (struct + indicator) ────────
    // Layout (left→right): [errLeft?][indLeft?] [struct cols] [indRight?][errRight?]
    const colWidths: number[] = [];
    const colX: number[] = [];

    // Reserve space: left side needs W_IND (indicator) + ERR_W + ERR_GAP (error ellipse)
    const leftIndicatorNames = hasLeftIndicators
        ? Array.from(indicatorGroups.entries())
            .filter(([name]) => (columns.get(name) ?? 0) === 0)
            .flatMap(([, indicators]) => indicators)
        : [];
    const rightIndicatorNames = hasRightIndicators
        ? Array.from(indicatorGroups.entries())
            .filter(([name]) => (columns.get(name) ?? 0) === maxStructCol)
            .flatMap(([, indicators]) => indicators)
        : [];
    const leftIndicatorW = leftIndicatorNames.length > 0
        ? Math.max(...leftIndicatorNames.map((name) => indicatorWidths.get(name) ?? IND_MIN_W))
        : 0;
    const rightIndicatorW = rightIndicatorNames.length > 0
        ? Math.max(...rightIndicatorNames.map((name) => indicatorWidths.get(name) ?? IND_MIN_W))
        : 0;

    const leftBlockW  = hasLeftIndicators  ? (ERR_W + ERR_GAP + leftIndicatorW + IND_L_GAP) : 0;
    const rightBlockW = hasRightIndicators ? (IND_GAP + rightIndicatorW + ERR_GAP + ERR_W) : 0;
    const totalW_struct = structColWidths.reduce((sum, width) => sum + width, 0) + (numStructCols - 1) * COL_GAP;
    const totalW        = leftBlockW + totalW_struct + rightBlockW;
    const availW        = PAGE_W - 2 * MARGIN;
    let curX            = MARGIN + Math.max(0, (availW - totalW) / 2);

    // indLeftX: x position of the left indicator column
    const indLeftX = hasLeftIndicators ? (curX + ERR_W + ERR_GAP) : -1;
    if (hasLeftIndicators) curX += ERR_W + ERR_GAP + leftIndicatorW + IND_L_GAP;

    // Structural columns x positions (stored in colX[0..numStructCols-1])
    for (let c = 0; c < numStructCols; c++) {
        colX.push(curX);
        colWidths.push(structColWidths[c]);
        curX += structColWidths[c] + COL_GAP;
    }

    // indRightX: x position of the right indicator column
    const indRightX = hasRightIndicators ? (curX - COL_GAP + IND_GAP) : -1;

    // ── 5b. Compute vertical space reserved for TOP indicator groups ────────
    // TOP indicators are laid out in a single HORIZONTAL row above the mediator.
    // Their error circles go ABOVE each indicator, so reserve space for ERR_H + ERR_GAP too.
    const topBlockH = hasTopIndicators ? (ERR_H + ERR_GAP + H_IND + IND_GAP) : 0;

    // ── 6. Assign structural variable y positions ─────────────────────────
    // Triangle layout when mediators exist (3+ structural cols):
    //   mediator cols sit ABOVE the IV/DV baseline row.
    const TRIANGLE_OFFSET = ROW_GAP * 2; // vertical gap between mediator and baseline

    // For left/right indicator columns each latent's row height = max(NODE_H, its indicator group height)
    // so the ellipse can be vertically centred among its own indicators.
    const indGroupHForVar = (v: string): number => {
        const inds = indicatorGroups.get(v);
        if (!inds || inds.length === 0) return NODE_H;
        return Math.max(NODE_H, inds.length * H_IND + (inds.length - 1) * IND_ROW);
    };
    const effectiveRowH = (v: string, c: number): number => {
        const isMed = hasTopIndicators && c > 0 && c < maxStructCol;
        const isInd = (c === 0 && hasLeftIndicators) || (c === maxStructCol && hasRightIndicators);
        return (isMed || !isInd) ? NODE_H : indGroupHForVar(v);
    };
    const colGapFor = (c: number): number => {
        const isMed = hasTopIndicators && c > 0 && c < maxStructCol;
        const isInd = (c === 0 && hasLeftIndicators) || (c === maxStructCol && hasRightIndicators);
        return (isMed || !isInd) ? ROW_GAP : IND_GROUP;
    };
    const computeColH = (c: number): number => {
        const ns = (colGroups.get(c) ?? []).slice();
        if (ns.length === 0) return 0;
        return ns.reduce((s, v) => s + effectiveRowH(v, c), 0)
            + Math.max(0, ns.length - 1) * colGapFor(c);
    };

    const maxMediatorRows = hasTopIndicators
        ? Math.max(...Array.from(colGroups.entries())
            .filter(([c]) => (c as number) > 0 && (c as number) < maxStructCol)
            .map(([, g]) => g.length), 1)
        : 0;
    const mediatorTotalH = hasTopIndicators
        ? maxMediatorRows * NODE_H + Math.max(0, maxMediatorRows - 1) * ROW_GAP
        : 0;

    // Baseline height: use effective heights so it matches actual indicator-aware spacing
    const baselineTotalH = hasTopIndicators
        ? Math.max(computeColH(0), computeColH(maxStructCol), NODE_H)
        : Math.max(...Array.from(colGroups.keys()).map(c => computeColH(c as number)), NODE_H);

    const totalNeededH = hasTopIndicators
        ? topBlockH + mediatorTotalH + TRIANGLE_OFFSET + baselineTotalH
        : baselineTotalH;

    const availH     = PAGE_H - 2 * MARGIN;
    const layoutStartY = MARGIN + Math.max(0, (availH - totalNeededH) / 2);

    // Mediator top: below top-indicator block
    const mediatorTopY   = layoutStartY + topBlockH;
    // Baseline: IV/DV row below the mediator
    const baselineStartY = hasTopIndicators
        ? mediatorTopY + mediatorTotalH + TRIANGLE_OFFSET
        : layoutStartY;

    const nodes = new Map<string, NodeLayout>();

    for (let c = 0; c < numStructCols; c++) {
        const colNodes = (colGroups.get(c) ?? []).slice().sort();
        const colTotalH = computeColH(c);
        const isMediatorCol = hasTopIndicators && c > 0 && c < maxStructCol;

        const colStartY = isMediatorCol
            ? mediatorTopY + (mediatorTotalH - colTotalH) / 2
            : baselineStartY + (baselineTotalH - colTotalH) / 2;

        let curY = colStartY;
        for (let r = 0; r < colNodes.length; r++) {
            const v = colNodes[r];
            const latent = variables.get(v)?.isLatent ?? false;
            const w = structuralWidth(v, latent);
            const h = NODE_H;
            const x = colX[c] + (colWidths[c] - w) / 2;
            const rowH = effectiveRowH(v, c);
            const y = curY + (rowH - h) / 2;  // centre ellipse within its effective row
            nodes.set(v, { name: v, isLatent: latent, x, y, w, h });
            curY += rowH + colGapFor(c);
        }
    }

    // ── 7. Position indicator variables (sequential, no overlap) ─────────
    // Classify by direction: LEFT (col 0), TOP (mediators), RIGHT (last col)
    type IndGroup = { latentName: string; indicators: string[]; parentCY: number };
    const leftGroups:  IndGroup[] = [];
    const topGroups:   IndGroup[] = [];
    const rightGroups: IndGroup[] = [];

    for (const [latentName, indicators] of indicatorGroups) {
        const parent = nodes.get(latentName);
        if (!parent) continue;
        const parentCol = columns.get(latentName) ?? 0;
        const grp: IndGroup = {
            latentName,
            indicators,
            parentCY: parent.y + parent.h / 2
        };
        if (parentCol === 0) leftGroups.push(grp);
        else if (hasTopIndicators && parentCol > 0 && parentCol < maxStructCol) topGroups.push(grp);
        else rightGroups.push(grp);
    }

    // Sort each side by parent's vertical centre
    leftGroups.sort( (a, b) => a.parentCY - b.parentCY);
    rightGroups.sort((a, b) => a.parentCY - b.parentCY);

    /** Place each indicator group centred on its own parent latent variable. */
    const placeGroups = (groups: IndGroup[], indX: number, indColW: number) => {
        if (groups.length === 0 || indX < 0) return;

        for (const { indicators, parentCY } of groups) {
            const groupH = indicators.length * H_IND + (indicators.length - 1) * IND_ROW;
            let iy = parentCY - groupH / 2;
            for (const indName of indicators) {
                const w = indicatorWidths.get(indName) ?? IND_MIN_W;
                nodes.set(indName, {
                    name: indName, isLatent: false,
                    x: indX + (indColW - w) / 2, y: iy, w, h: H_IND
                });
                iy += H_IND + IND_ROW;
            }
        }
    };

    placeGroups(leftGroups,  indLeftX,  leftIndicatorW);
    placeGroups(rightGroups, indRightX, rightIndicatorW);

    // Place TOP groups: indicators in a HORIZONTAL row above their mediator latent.
    // All indicators use the same width (max of group) for uniform visual spacing.
    for (const { latentName, indicators } of topGroups) {
        const parent = nodes.get(latentName);
        if (!parent) continue;
        const parentCX = parent.x + parent.w / 2;
        // Uniform width = max width in the group for even distribution
        const uniformW = Math.max(...indicators.map(n => indicatorWidths.get(n) ?? IND_MIN_W));
        const totalRowW = indicators.length * uniformW + (indicators.length - 1) * IND_GROUP;
        let ix = parentCX - totalRowW / 2;
        const iy = parent.y - IND_GAP - H_IND;
        for (const indName of indicators) {
            nodes.set(indName, {
                name: indName, isLatent: false,
                x: ix, y: iy, w: uniformW, h: H_IND
            });
            ix += uniformW + IND_GROUP;
        }
    }

    // ── 8. Position error/disturbance terms ───────────────────────────────
    for (const [errName, targetName] of errorTermMap) {
        const target = nodes.get(targetName);
        if (!target) continue;

        if (allIndicators.has(targetName)) {
            // Determine which direction the indicator faces
            let indDir: 'left' | 'top' | 'right' = 'left';
            for (const [lat, inds] of indicatorGroups) {
                if (inds.includes(targetName)) {
                    const col = columns.get(lat) ?? 0;
                    if (col === 0) indDir = 'left';
                    else if (hasTopIndicators && col > 0 && col < maxStructCol) indDir = 'top';
                    else indDir = 'right';
                    break;
                }
            }
            let ex: number, ey: number;
            if (indDir === 'top') {
                // Error circle ABOVE the indicator (same outer direction as indicator)
                ex = target.x + (target.w - ERR_W) / 2;
                ey = Math.max(MARGIN, target.y - ERR_GAP - ERR_H);
            } else if (indDir === 'left') {
                ex = Math.max(MARGIN, target.x - ERR_GAP - ERR_W);
                ey = target.y + (target.h - ERR_H) / 2;
            } else {
                ex = target.x + target.w + ERR_GAP;
                ey = target.y + (target.h - ERR_H) / 2;
            }
            nodes.set(errName, { name: errName, isLatent: true, x: ex, y: ey, w: ERR_W, h: ERR_H });
        } else {
            // Structural / latent disturbance term.
            // Mediator latents have indicators above them → place disturbance to the RIGHT
            // to avoid overlapping with the top indicator row.
            const targetCol = columns.get(targetName) ?? -1;
            const isMediatorLatent = hasTopIndicators
                && targetCol > 0 && targetCol < maxStructCol;
            let ex: number, ey: number;
            if (isMediatorLatent) {
                ex = target.x + target.w + ERR_GAP;
                ey = target.y + (target.h - ERR_H) / 2;
            } else {
                ex = target.x + target.w / 2 - ERR_W / 2;
                ey = Math.max(MARGIN, target.y - ERR_GAP - ERR_H);
            }
            nodes.set(errName, { name: errName, isLatent: true, x: ex, y: ey, w: ERR_W, h: ERR_H });
        }
    }

    return { nodes, pageWidthIn: PAGE_W, pageHeightIn: PAGE_H };
}
