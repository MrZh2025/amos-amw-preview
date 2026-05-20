// Parse a plain-text / Markdown file into an AMOS path-diagram model.
//
// Supported input formats (lines are processed independently):
//   变量A -> 变量B          single-headed regression path
//   变量A --> 变量B         alternative single-headed
//   变量A → 变量B           Unicode arrow
//   变量A <-> 变量B         double-headed covariance arc
//   变量A <--> 变量B        alternative double-headed
//   变量A ↔ 变量B           Unicode double-headed
//   (潜变量) -> 观测变量    parentheses mark latent variables (ellipses)
//   [观测变量] -> 结果      square brackets mark observed (rectangles)
//   变量名 前缀 数量         CFA: latent + N indicators named 前缀1…前缀N
//   # anything             comment, ignored
//   // anything            comment, ignored

export interface ParsedVariable {
    /** Display name (without brackets). */
    name: string;
    /** true = ellipse (latent/error); false = rectangle (observed). */
    isLatent: boolean;
}

export interface ParsedPath {
    from: string;
    to: string;
    /** true = covariance arc (double-headed); false = regression arrow. */
    bidirectional: boolean;
}

export interface ParsedModel {
    /** All unique variables keyed by clean name. */
    variables: Map<string, ParsedVariable>;
    paths: ParsedPath[];
    title: string;
    /**
     * CFA indicator groups: latentName → ordered list of indicator names.
     * Populated when the parser sees lines like "变量名 前缀 数量".
     */
    indicatorGroups: Map<string, string[]>;
}

// Regex that captures: <term> <arrow> <term>
// Supports: ->, -->, →, <->, <-->, ↔, ←→
const REL_RE = /^(.+?)\s*(<[-–—]+>|[-–—]+>|→|↔|←→)\s*(.+)$/;

/** Strip a comment from a line (# or // style). */
function stripComment(line: string): string {
    // // style comments
    const slashIdx = line.indexOf('//');
    if (slashIdx >= 0) line = line.substring(0, slashIdx);
    // # style comments
    const hashIdx = line.indexOf('#');
    if (hashIdx >= 0) line = line.substring(0, hashIdx);
    return line.trim();
}

/** Parse a raw variable token, stripping bracket markers. */
function parseVarToken(raw: string): ParsedVariable | null {
    raw = raw.trim();
    if (!raw) return null;

    // （latent）or (latent) — full-width or ASCII parentheses
    const latentMatch = raw.match(/^[（(]\s*(.+?)\s*[）)]$/);
    if (latentMatch) {
        return { name: latentMatch[1].trim(), isLatent: true };
    }

    // 【observed】or [observed]
    const obsMatch = raw.match(/^[【\[]\s*(.+?)\s*[】\]]$/);
    if (obsMatch) {
        return { name: obsMatch[1].trim(), isLatent: false };
    }

    // Plain name — must be non-empty and reasonably short
    if (raw.length > 0 && raw.length <= 60) {
        return { name: raw, isLatent: false };
    }
    return null;
}

/** Determine whether an arrow token represents a bidirectional covariance. */
function isBidirectional(arrow: string): boolean {
    return arrow.startsWith('<') || arrow === '↔' || arrow === '←→';
}

// Regex for CFA indicator declaration: "变量名 前缀 数量"
// Captures: (latent name)(prefix)(count)
// The prefix must start with a letter; count must be a positive integer.
// The latent name can contain any characters (including Chinese) except digits-only endings.
const CFA_RE = /^(.+?)\s+([A-Za-z][A-Za-z0-9_]*)\s+(\d+)\s*$/;

/**
 * Parse the text content of a .txt or .md file and return a ParsedModel.
 * @param text   Raw file text (any line ending).
 * @param title  Optional model title (e.g. the filename stem).
 */
export function parseTextModel(text: string, title = ''): ParsedModel {
    const variables      = new Map<string, ParsedVariable>();
    const paths: ParsedPath[] = [];
    const indicatorGroups = new Map<string, string[]>();

    const lines = text.split(/\r\n|\r|\n/);

    for (const rawLine of lines) {
        const line = stripComment(rawLine);
        if (!line) continue;

        // ── Priority 1: structural path (contains an arrow) ──────────────
        const relMatch = line.match(REL_RE);
        if (relMatch) {
            const fromVar = parseVarToken(relMatch[1]);
            const toVar   = parseVarToken(relMatch[3]);
            if (!fromVar || !toVar) continue;

            // Merge into variable map; latent flag wins if seen in any context
            const mergeVar = (v: ParsedVariable) => {
                const existing = variables.get(v.name);
                if (!existing) {
                    variables.set(v.name, { ...v });
                } else if (v.isLatent && !existing.isLatent) {
                    existing.isLatent = true;
                }
            };
            mergeVar(fromVar);
            mergeVar(toVar);

            paths.push({
                from: fromVar.name,
                to:   toVar.name,
                bidirectional: isBidirectional(relMatch[2])
            });
            continue;
        }

        // ── Priority 2: CFA indicator declaration "变量名 前缀 数量" ──────
        const cfaMatch = line.match(CFA_RE);
        if (cfaMatch) {
            const latentName = cfaMatch[1].trim();
            const prefix     = cfaMatch[2];
            const count      = parseInt(cfaMatch[3], 10);
            if (count < 1 || count > 99) continue; // sanity check

            // Register the latent variable
            if (!variables.has(latentName)) {
                variables.set(latentName, { name: latentName, isLatent: true });
            } else {
                variables.get(latentName)!.isLatent = true; // ensure it's latent
            }

            // Register each indicator and path latent → indicator
            const indicators: string[] = [];
            for (let i = 1; i <= count; i++) {
                const indName = `${prefix}${i}`;
                indicators.push(indName);
                if (!variables.has(indName)) {
                    variables.set(indName, { name: indName, isLatent: false });
                }
                paths.push({ from: latentName, to: indName, bidirectional: false });
            }

            indicatorGroups.set(latentName, indicators);
            continue;
        }
    }

    return { variables, paths, title, indicatorGroups };
}
