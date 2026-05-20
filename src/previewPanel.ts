// Build the webview HTML for both the custom editor and the "Open Preview
// to the Side" command. The HTML embeds the parsed SVG inside a div that
// our `media/preview.js` then makes pan/zoomable.

import * as vscode from 'vscode';

export interface PreviewHtmlOptions {
    webview: vscode.Webview;
    extensionUri: vscode.Uri;
    svg: string;
    title: string;
    objectCount: number;
    version: string;
}

export function buildPreviewHtml(opts: PreviewHtmlOptions): string {
    const { webview, extensionUri, svg, title, objectCount, version } = opts;
    const nonce = makeNonce();
    const styleUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'media', 'preview.css')
    );
    const scriptUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'media', 'preview.js')
    );
    const csp = [
        `default-src 'none'`,
        `img-src ${webview.cspSource} data:`,
        `style-src ${webview.cspSource} 'unsafe-inline'`,
        `script-src 'nonce-${nonce}'`,
        `font-src ${webview.cspSource}`
    ].join('; ');

    const safeTitle = escapeHtml(title);
    const status = `${objectCount} object${objectCount === 1 ? '' : 's'} · AMOS v${escapeHtml(version)}`;

    return `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <link rel="stylesheet" href="${styleUri}">
    <title>${safeTitle}</title>
</head>
<body>
    <div class="toolbar" role="toolbar" aria-label="Diagram view">
        <button type="button" data-action="zoom-out" title="Zoom out (Ctrl+-)">&#x2212;</button>
        <span id="zoomLevel" class="zoom-level">100%</span>
        <button type="button" data-action="zoom-in" title="Zoom in (Ctrl++)">&#x2b;</button>
        <button type="button" data-action="reset" title="Reset to 100% and recenter">Reset</button>
        <button type="button" data-action="fit" title="Fit page to window">Fit</button>
        <span class="status">${status}</span>
    </div>
    <div id="viewport" class="viewport" tabindex="0">
        <div id="stage" class="stage">
            ${svg}
        </div>
    </div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function makeNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < 32; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
}

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]!));
}
