// AMOS colors are stored as 8-hex-digit ARGB strings, e.g. `#325F9EA0`
// (alpha=0x32, R=0x5F, G=0x9E, B=0xA0). SVG / CSS uses #RRGGBB plus a separate
// opacity property, so we split them here.

export interface ParsedColor {
    /** `#RRGGBB`, always 7 chars including the leading `#`. */
    hex: string;
    /** Opacity in the range [0, 1] derived from the alpha byte. */
    opacity: number;
}

/** Parse an AMOS `#AARRGGBB` color string. Returns black/opaque on bad input. */
export function parseAmwColor(s: string | undefined | null): ParsedColor {
    if (!s) {
        return { hex: '#000000', opacity: 1 };
    }
    const trimmed = s.trim();
    if (!/^#[0-9A-Fa-f]{8}$/.test(trimmed)) {
        // Some entries may be `#RRGGBB` or empty; fall back gracefully.
        if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) {
            return { hex: trimmed.toUpperCase(), opacity: 1 };
        }
        return { hex: '#000000', opacity: 1 };
    }
    const aa = parseInt(trimmed.substring(1, 3), 16);
    const rr = trimmed.substring(3, 5).toUpperCase();
    const gg = trimmed.substring(5, 7).toUpperCase();
    const bb = trimmed.substring(7, 9).toUpperCase();
    return {
        hex: `#${rr}${gg}${bb}`,
        opacity: aa / 255
    };
}

/** Convenience: a `style="fill:...;fill-opacity:...;..."` style chunk. */
export function fillStyle(color: ParsedColor): string {
    return `fill:${color.hex};fill-opacity:${color.opacity.toFixed(3)}`;
}

export function strokeStyle(color: ParsedColor, width: number): string {
    return `stroke:${color.hex};stroke-opacity:${color.opacity.toFixed(3)};stroke-width:${width.toFixed(2)}`;
}
