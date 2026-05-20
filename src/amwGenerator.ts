import { ParsedModel, ParsedPath } from './textParser';
import { LayoutResult, NodeLayout } from './layoutEngine';

const SCHEMA: Array<[string, number]> = [
    ['o_type', 4],
    ['originx', 5],
    ['originy', 5],
    ['termx', 5],
    ['termy', 5],
    ['p_fontsize', 4],
    ['p_fontbold', 3],
    ['p_fontitalic', 3],
    ['pp_fontsize', 4],
    ['pp_fontbold', 3],
    ['pp_fontitalic', 3],
    ['pp_tilt', 3],
    ['penwidth', 4],
    ['obj1', 4],
    ['obj2', 4],
    ['phi', 5],
    ['curvature', 5],
    ['value1', 2],
    ['value2', 2],
    ['value_position', 5],
    ['title_position', 5],
    ['label', 1],
    ['styles', 1],
    ['position1', 5],
    ['position2', 5],
    ['link', 4],
    ['allgroups', 4],
    ['fillcolor', 6],
    ['bordercolor', 6],
    ['textcolor', 6],
    ['parametercolor', 6],
    ['fillstyle', 4],
    ['longlabel', 1],
    ['invisiblepicture', 3],
    ['invisiblename', 3],
    ['invisibleparameters', 3],
    ['fillcolor2', 6],
    ['bordercolor2', 6],
    ['fillangle', 5],
    ['borderangle', 5],
    ['FillLinearOrRadial', 4],
    ['RandomSizeAndLocation', 3],
    ['custom', 1],
];

type FieldMap = Map<string, string>;

interface Point {
    x: number;
    y: number;
}

function blankFields(): FieldMap {
    const fields = new Map<string, string>();
    for (const [name] of SCHEMA) {
        fields.set(name, '');
    }
    return fields;
}

function setField(fields: FieldMap, key: string, value: string | number): void {
    fields.set(key, String(value));
}

function centerOf(node: NodeLayout): Point {
    return {
        x: node.x + node.w / 2,
        y: node.y + node.h / 2,
    };
}

function clipBoundary(node: NodeLayout, toward: Point): Point {
    const center = centerOf(node);
    const dx = toward.x - center.x;
    const dy = toward.y - center.y;
    if (dx === 0 && dy === 0) {
        return center;
    }

    if (node.isLatent) {
        const rx = node.w / 2 || 1;
        const ry = node.h / 2 || 1;
        const ux = dx / rx;
        const uy = dy / ry;
        const len = Math.hypot(ux, uy) || 1;
        const t = 1 / len;
        return {
            x: center.x + dx * t,
            y: center.y + dy * t,
        };
    }

    const halfW = node.w / 2 || 1;
    const halfH = node.h / 2 || 1;
    const scaleX = dx === 0 ? Infinity : halfW / Math.abs(dx);
    const scaleY = dy === 0 ? Infinity : halfH / Math.abs(dy);
    const t = Math.min(scaleX, scaleY);
    return {
        x: center.x + dx * t,
        y: center.y + dy * t,
    };
}

function makePathKey(from: string, to: string): string {
    return `${from}\u0000${to}`;
}

function fitFontSize(label: string, w: number, h: number): number {
    if (!label) {
        return 12;
    }
    const isChinese = /[\u4E00-\u9FFF]/.test(label);
    const charW = isChinese ? 1.0 : 0.58;
    const textWidth = label.length * charW;
    const maxW = w * 72 * 2.4;
    const maxH = h * 72 * 1.74;
    const fitW = maxW / textWidth;
    const size = Math.min(fitW, maxH, 500);
    return Math.max(6, Math.round(size));
}

function makeShape(
    oType: 1 | 2,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string
): FieldMap {
    const fontSize = fitFontSize(label, w, h);
    const fields = blankFields();
    setField(fields, 'o_type', oType);
    setField(fields, 'originx', x.toFixed(6));
    setField(fields, 'originy', y.toFixed(6));
    setField(fields, 'termx', (x + w).toFixed(6));
    setField(fields, 'termy', (y + h).toFixed(6));
    setField(fields, 'p_fontsize', fontSize);
    setField(fields, 'p_fontbold', 0);
    setField(fields, 'p_fontitalic', 0);
    setField(fields, 'pp_fontsize', 10);
    setField(fields, 'pp_fontbold', 0);
    setField(fields, 'pp_fontitalic', 0);
    setField(fields, 'pp_tilt', 1);
    setField(fields, 'penwidth', 0);
    setField(fields, 'obj1', 0);
    setField(fields, 'obj2', 0);
    setField(fields, 'phi', 0);
    setField(fields, 'curvature', 0);
    setField(fields, 'value_position', '0.21');
    setField(fields, 'title_position', '0.5');
    setField(fields, 'label', label);
    setField(fields, 'position1', 0);
    setField(fields, 'position2', 0);
    setField(fields, 'link', 0);
    setField(fields, 'allgroups', -1);
    setField(fields, 'fillcolor', '#FFFFFFFF');
    setField(fields, 'bordercolor', '#FF000000');
    setField(fields, 'textcolor', '#FF000000');
    setField(fields, 'parametercolor', '#FF000000');
    setField(fields, 'fillstyle', 0);
    setField(fields, 'longlabel', label);
    setField(fields, 'invisiblepicture', 0);
    setField(fields, 'invisiblename', 0);
    setField(fields, 'invisibleparameters', 0);
    setField(fields, 'fillcolor2', '#FFFFFFFF');
    setField(fields, 'bordercolor2', '#FF000000');
    setField(fields, 'fillangle', 0);
    setField(fields, 'borderangle', 0);
    setField(fields, 'FillLinearOrRadial', 0);
    setField(fields, 'RandomSizeAndLocation', 0);
    return fields;
}

function makePath(
    obj1: number,
    obj2: number,
    ox: number,
    oy: number,
    tx: number,
    ty: number,
    curvature = 0,
    value1 = ''
): FieldMap {
    const fields = blankFields();
    setField(fields, 'o_type', 4);
    setField(fields, 'originx', ox.toFixed(6));
    setField(fields, 'originy', oy.toFixed(6));
    setField(fields, 'termx', tx.toFixed(6));
    setField(fields, 'termy', ty.toFixed(6));
    setField(fields, 'p_fontsize', 12);
    setField(fields, 'p_fontbold', 0);
    setField(fields, 'p_fontitalic', 0);
    setField(fields, 'pp_fontsize', 10);
    setField(fields, 'pp_fontbold', 0);
    setField(fields, 'pp_fontitalic', 0);
    setField(fields, 'pp_tilt', 1);
    setField(fields, 'penwidth', 0);
    setField(fields, 'obj1', obj1);
    setField(fields, 'obj2', obj2);
    setField(fields, 'phi', 0);
    setField(fields, 'curvature', curvature);
    if (value1) {
        setField(fields, 'value1', value1);
    }
    setField(fields, 'value_position', '0.25');
    setField(fields, 'title_position', '0.5');
    setField(fields, 'position1', 0);
    setField(fields, 'position2', 0);
    setField(fields, 'link', 0);
    setField(fields, 'allgroups', -1);
    setField(fields, 'fillcolor', '#FFFFFFFF');
    setField(fields, 'bordercolor', '#FF000000');
    setField(fields, 'textcolor', '#FF000000');
    setField(fields, 'parametercolor', '#FF000000');
    setField(fields, 'fillstyle', 0);
    setField(fields, 'invisiblepicture', 0);
    setField(fields, 'invisiblename', 0);
    setField(fields, 'invisibleparameters', 0);
    setField(fields, 'fillcolor2', '#FFFFFFFF');
    setField(fields, 'bordercolor2', '#FF000000');
    setField(fields, 'fillangle', 0);
    setField(fields, 'borderangle', 0);
    setField(fields, 'FillLinearOrRadial', 0);
    setField(fields, 'RandomSizeAndLocation', 0);
    return fields;
}

/** AMOS covariance arc: o_type=8, black fill, phi=π/4, curvature=0.25 */
function makeCovariance(
    obj1: number,
    obj2: number,
    ox: number,
    oy: number,
    tx: number,
    ty: number
): FieldMap {
    const fields = blankFields();
    setField(fields, 'o_type', 8);
    setField(fields, 'originx', ox.toFixed(6));
    setField(fields, 'originy', oy.toFixed(6));
    setField(fields, 'termx', tx.toFixed(6));
    setField(fields, 'termy', ty.toFixed(6));
    setField(fields, 'p_fontsize', 18);
    setField(fields, 'p_fontbold', 0);
    setField(fields, 'p_fontitalic', 0);
    setField(fields, 'pp_fontsize', 10);
    setField(fields, 'pp_fontbold', 0);
    setField(fields, 'pp_fontitalic', 0);
    setField(fields, 'pp_tilt', 1);
    setField(fields, 'penwidth', 0);
    setField(fields, 'obj1', obj1);
    setField(fields, 'obj2', obj2);
    setField(fields, 'phi', (Math.PI / 4).toFixed(7));  // 0.7853982 — matches AMOS reference
    setField(fields, 'curvature', '0.12');               // preview Bezier offset (inches * DPI)
    setField(fields, 'value_position', '0.25');
    setField(fields, 'title_position', '0');
    setField(fields, 'position1', '0.294880525747675');
    setField(fields, 'position2', '0.705119474252325');
    setField(fields, 'link', 0);
    setField(fields, 'allgroups', -1);
    setField(fields, 'fillcolor', '#FF000000');
    setField(fields, 'bordercolor', '#FF000000');
    setField(fields, 'textcolor', '#FF000000');
    setField(fields, 'parametercolor', '#FF000000');
    setField(fields, 'fillstyle', 0);
    setField(fields, 'invisiblepicture', 0);
    setField(fields, 'invisiblename', 0);
    setField(fields, 'invisibleparameters', 0);
    setField(fields, 'fillcolor2', '#FF000000');
    setField(fields, 'bordercolor2', '#FF000000');
    setField(fields, 'fillangle', 0);
    setField(fields, 'borderangle', 0);
    setField(fields, 'FillLinearOrRadial', 0);
    setField(fields, 'RandomSizeAndLocation', -1);
    return fields;
}

function amosTimestamp(): string {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}-${d.getMinutes()}-${d.getSeconds()}-${d.getMilliseconds()}`;
}

function isErrorLoading(path: ParsedPath): boolean {
    return (/^e\d+$/.test(path.from) || /^d\d+$/.test(path.from)) && !path.bidirectional;
}

export function generateAmw(model: ParsedModel, layout: LayoutResult): Buffer {
    const lines: string[] = [];
    const emit = (...values: string[]) => {
        for (const value of values) {
            lines.push(value);
        }
    };

    emit('!@!!Please do not edit this file');

    emit('!@!pr');
    emit(
        'DisplayVariableLabels=True',
        'vs_typeface=Default Typeface',
        'ps_typeface=Default Typeface',
        'ts_typeface=Default Typeface',
        'vp_typeface=Default Typeface',
        'pp_typeface=Default Typeface',
        'tp_typeface=Default Typeface',
        'vp_fontsize=12',
        'pp_fontsize=10',
        'tp_fontsize=18',
        'vp_bold=0',
        'pp_bold=0',
        'tp_bold=0',
        'vp_italic=0',
        'pp_italic=0',
        'tp_italic=0',
        'pp_tilt=1',
        'pos_rect=0.21',
        'pos_ellipse=0.295',
        'pos_path=0.25',
        'pos_covar=0.25',
        'decimal_places_general=2',
        'decimal_places=3',
        'px1=2',
        'px2=0',
        'px3=0',
        'px4=0',
        'ah1=10',
        'ah2=0',
        'ah3=0',
        'ah4=0',
        `page_height=${layout.pageHeightIn}`,
        `page_width=${layout.pageWidthIn}`,
        'top_margin=0.75',
        'bottom_margin=0.75',
        'left_margin=0.75',
        'right_margin=0.75',
        'top_border=0',
        'bottom_border=0',
        'left_border=0',
        'right_border=0',
        'border_flag=0',
        'GraphicsOrientation=1',
        'snap=0',
        'grid=0',
        'balloon=1',
        'means=False',
        'distinct=False',
        'ObjectFillColor=#FFFFFFFF',
        'ObjectFillColor2=#FFFFFFFF',
        'ObjectBorderColor=#FF000000',
        'ObjectBorderColor2=#FF000000',
        'ObjectNameColor=#FF000000',
        'ObjectParameterColor=#FF000000',
        'ObjectFillAngle=45',
        'ObjectBorderAngle=135',
        'ObjectFillLinearOrRadial=0',
        'ObjectInvisiblePicture=False',
        'ObjectInvisibleName=False',
        'ObjectInvisibleParameters=False',
        'custom=',
        'ObjectPenWidth=0',
        'ObjectFillStyle=0',
        'UseDataScalingOptions=False',
        'AllowClustering=False',
        'ObjectAllGroupsChecked=True',
        'UserEstimandFilePath=.',
        'endpr',
        '!@!ee'
    );

    emit('!@!dollar');
    emit(
        '$domods=0',
        '$dobootstrap=0',
        '$doconfidencebc=0',
        '$doconfidencepc=0',
        '$dopermute=0',
        '$DoPermuteRandom',
        '$ml',
        '$IncFitBoth',
        '$noemulisrel6',
        '$nomeansintercepts',
        '$chicorrect=',
        '$crit1=1E-05',
        '$crit2=0.001',
        '$iterations=50',
        '$fisher=0',
        '$nononpositive',
        '$nounidentified',
        '$unbiased',
        '$usebiased',
        '$technical',
        '$nostandardized',
        '$nosmc',
        '$nosamplemom',
        '$nodseparation',
        '$noimpliedmoments',
        '$nobigfittedmom',
        '$noresidualmoments',
        '$nototaleffects',
        '$nofactorscores',
        '$nocovest',
        '$nocorest',
        '$nocrdiff',
        '$nonormalitycheck',
        '$noobservedinfo',
        '$mods=4',
        '$bootstrap=200',
        '$nobootverify',
        '$nobootnormal',
        '$nobootadf',
        '$nobootml',
        '$nobootgls',
        '$nobootsls',
        '$nobootuls',
        '$nobootbs',
        '$confidencepc=90',
        '$confidencebc=90',
        '$bootfactor=1',
        '$nopermutedetail',
        '$permute=500',
        '$seed=1',
        '$nospecran',
        '$model',
        'Default model',
        '',
        'EndDollar',
        '!@!ee'
    );

    const ts = amosTimestamp();
    emit('!@!da', ts, ts, ts, '!@!ee');
    emit('!@!ti', model.title || '', '!@!ee');
    emit('!@!ng', '1');
    emit('!@!at');
    emit(String(SCHEMA.length));
    for (const [name, type] of SCHEMA) {
        emit(`${name},${type}`);
    }
    emit('!@!ee');
    emit('!@!version', '2900');

    const shapeFields: FieldMap[] = [];
    const varIndex = new Map<string, number>();

    for (const [name, info] of model.variables) {
        const node = layout.nodes.get(name);
        if (!node) {
            continue;
        }
        const oType: 1 | 2 = info.isLatent ? 2 : 1;
        shapeFields.push(makeShape(oType, node.x, node.y, node.w, node.h, name));
        varIndex.set(name, shapeFields.length);
    }

    const firstIndicatorPaths = new Set<string>();
    for (const [latentName, indicators] of model.indicatorGroups) {
        if (indicators.length > 0) {
            firstIndicatorPaths.add(makePathKey(latentName, indicators[0]));
        }
    }

    const pathFields: FieldMap[] = [];
    for (const path of model.paths) {
        const i1 = varIndex.get(path.from);
        const i2 = varIndex.get(path.to);
        if (i1 === undefined || i2 === undefined) {
            continue;
        }

        const fromNode = layout.nodes.get(path.from);
        const toNode = layout.nodes.get(path.to);
        if (!fromNode || !toNode) {
            continue;
        }

        const fromPoint = clipBoundary(fromNode, centerOf(toNode));
        const toPoint = clipBoundary(toNode, centerOf(fromNode));

        if (path.bidirectional) {
            // AMOS uses o_type=8 (not 4) for covariance/bidirectional arcs.
            // Arc endpoints must be on the SIDE of each shape (perpendicular to
            // the chord), not the facing sides — AMOS uses stored originx/y
            // directly to determine the arc shape.
            const fromC = centerOf(fromNode);
            const toC   = centerOf(toNode);
            const dx = toC.x - fromC.x;
            const dy = toC.y - fromC.y;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len, uy = dy / len;       // chord unit vector
            const lx = uy,        ly = -ux;            // LEFT perp (CW in y-down screen)
            // Blend: SIDE=1 → pure left (most curved), SIDE=0 → direct (straight)
            // 0.35 gives a gentle arc similar to AMOS native covariance style
            const SIDE = 0.05;
            const adx = lx * SIDE + ux * (1 - SIDE);
            const ady = ly * SIDE + uy * (1 - SIDE);
            const BIG = 1e6;
            const sideFrom = clipBoundary(fromNode, { x: fromC.x + adx * BIG, y: fromC.y + ady * BIG });
            const sideTo   = clipBoundary(toNode,   { x: toC.x   + adx * BIG, y: toC.y   + ady * BIG });
            pathFields.push(makeCovariance(i1, i2, sideFrom.x, sideFrom.y, sideTo.x, sideTo.y));
            continue;
        }

        let value1 = '';
        // Only latent → first indicator gets fixed coefficient "1" (for identification).
        // Error term paths do not display the "1" to keep the diagram clean.
        if (firstIndicatorPaths.has(makePathKey(path.from, path.to))) {
            value1 = '1';
        }

        pathFields.push(
            makePath(i1, i2, fromPoint.x, fromPoint.y, toPoint.x, toPoint.y, 0, value1)
        );
    }

    const objects = [...shapeFields, ...pathFields];

    emit('!@!ob');
    emit(String(objects.length));
    for (const object of objects) {
        for (const [name] of SCHEMA) {
            emit(object.get(name) ?? '');
        }
    }
    emit('!@!ee');

    emit('!@!tx', '', '!@!ee');
    emit('!@!dbname', '');
    emit('!@!dbtype', '2');
    emit('!@!dbconnect', '');
    emit('!@!dbtable', '');
    emit('!@!dbgvarname', '');
    emit('!@!dbgvartype', '0');
    emit('!@!dbgvaluedex', '0');
    emit('!@!dbgvaluen', '0');
    emit('!@!dbgvaluec', '');
    emit('!@!gn', 'Group number 1');
    emit('!@!xx', '');

    const text = '\ufeff' + lines.join('\r\n') + '\r\n';
    const buffer = Buffer.allocUnsafe(text.length * 2);
    for (let i = 0; i < text.length; i++) {
        buffer.writeUInt16LE(text.charCodeAt(i), i * 2);
    }
    return buffer;
}
