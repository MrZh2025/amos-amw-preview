// Type definitions for the parsed AMOS .amw model.
//
// The .amw file is a UTF-16LE, line-based, section-delimited text format
// produced by IBM SPSS AMOS. We only model the portions that affect rendering.

/** A single attribute definition from the `!@!at` schema block. */
export interface AmwSchemaField {
    /** Field name, e.g. `o_type`, `originx`, `label`. */
    name: string;
    /** Numeric type code AMOS records (3=bool, 4=int, 5=double, 6=color, 1/2=string). */
    typeCode: number;
}

/** One graphical object from the `!@!ob` block (rectangle, ellipse, or path). */
export interface AmwObject {
    /** 0-based index into the object array. */
    index: number;
    /** o_type: 1 = rectangle (observed), 2 = ellipse (latent / error), 4 = path. */
    oType: number;
    /** Origin point in inches (top-left for shapes, start for paths). */
    originX: number;
    originY: number;
    /** Terminal point in inches (bottom-right for shapes, end for paths). */
    termX: number;
    termY: number;
    /** Variable / parameter label font size. */
    pFontSize: number;
    pFontBold: boolean;
    pFontItalic: boolean;
    /** Parameter label font size (for path coefficients). */
    ppFontSize: number;
    ppFontBold: boolean;
    ppFontItalic: boolean;
    /** Pen width (line thickness) for the object's border / line. */
    penWidth: number;
    /** Index of the object this path starts from (for paths). 1-based, 0 means none. */
    obj1: number;
    /** Index of the object this path ends at (for paths). 1-based, 0 means none. */
    obj2: number;
    /** Arc parameter for covariance curves. */
    phi: number;
    /** Curvature parameter for covariance curves. */
    curvature: number;
    /** Numeric value 1 (parameter constraint shown on a path, e.g. "1" for fixed loading). */
    value1: string;
    /** Numeric value 2 (e.g. variance value on an error term). */
    value2: string;
    /** Where along the path to draw value1 (0..1). */
    valuePosition: number;
    /** Where along the path to draw the title/label (0..1). */
    titlePosition: number;
    /** Object label (e.g. `F1`, `e1`). For observed-variable rectangles this may be empty
     *  because the variable name typically comes from the bound dataset. */
    label: string;
    /** Style flag bits. */
    styles: string;
    /** Auxiliary positions used by paths for offset/alignment of the parameter label. */
    position1: number;
    position2: number;
    /** Link / group index. */
    link: number;
    /** -1 = all groups, otherwise group index. */
    allGroups: number;
    /** Colors stored as `#AARRGGBB` (alpha-red-green-blue). */
    fillColor: string;
    borderColor: string;
    textColor: string;
    parameterColor: string;
    /** 0 = solid, other = pattern (we render solid only in v0.1). */
    fillStyle: number;
    /** Long label / tooltip. */
    longLabel: string;
    invisiblePicture: boolean;
    invisibleName: boolean;
    invisibleParameters: boolean;
    /** Secondary color for gradient fills. */
    fillColor2: string;
    borderColor2: string;
    fillAngle: number;
    borderAngle: number;
    /** 0 = linear gradient, 1 = radial. */
    fillLinearOrRadial: number;
    randomSizeAndLocation: boolean;
    custom: string;
    /** All raw field values keyed by schema name, preserved for the debug JSON command. */
    raw: Record<string, string>;
}

/** Page geometry & default rendering preferences from the `!@!pr` block. */
export interface AmwSettings {
    pageWidthIn: number;
    pageHeightIn: number;
    topMarginIn: number;
    bottomMarginIn: number;
    leftMarginIn: number;
    rightMarginIn: number;
    /** Default colors and font sizes (may be overridden per-object). */
    defaultFillColor: string;
    defaultFillColor2: string;
    defaultBorderColor: string;
    defaultNameColor: string;
    defaultParameterColor: string;
    /** Display flag: show variable labels (true) or names (false). */
    displayVariableLabels: boolean;
    /** Raw key/value pairs from the `!@!pr` section, for debugging. */
    raw: Record<string, string>;
}

/** The fully-parsed model. */
export interface AmwModel {
    /** AMOS version stored in the `!@!version` block (e.g. `"2600"`). */
    version: string;
    /** Free-form title from `!@!ti`. */
    title: string;
    /** Number of groups declared in `!@!ng`. */
    numGroups: number;
    /** Page geometry / display defaults. */
    settings: AmwSettings;
    /** Attribute schema (43 entries in observed AMOS 26 files). */
    schema: AmwSchemaField[];
    /** Parsed objects. */
    objects: AmwObject[];
}
