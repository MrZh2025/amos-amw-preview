// Custom read-only editor that opens a `.amw` file directly as a rendered
// path diagram inside a webview. The underlying document is treated as a
// binary blob (we read the raw bytes ourselves to honour the UTF-16LE
// encoding) so we never touch VS Code's text decoding pipeline.

import * as vscode from 'vscode';
import * as fs from 'fs';
import { parseAmw } from './parser';
import { renderSvg } from './renderer';
import { buildPreviewHtml } from './previewPanel';
import { AmwModel } from './types';

class AmwDocument implements vscode.CustomDocument {
    constructor(public readonly uri: vscode.Uri) {}
    dispose(): void { /* nothing to clean up */ }
}

export class AmwEditorProvider implements vscode.CustomReadonlyEditorProvider<AmwDocument> {
    public static readonly viewType = 'amwPreview.editor';

    constructor(private readonly context: vscode.ExtensionContext) {}

    public openCustomDocument(uri: vscode.Uri): AmwDocument {
        return new AmwDocument(uri);
    }

    public async resolveCustomEditor(
        document: AmwDocument,
        webviewPanel: vscode.WebviewPanel
    ): Promise<void> {
        // Defensive wrapper: resolveCustomEditor must NEVER reject, otherwise
        // VS Code shows "The file is in the wrong format." even when the file
        // is perfectly valid.
        try {
            webviewPanel.webview.options = {
                enableScripts: true,
                localResourceRoots: [
                    vscode.Uri.joinPath(this.context.extensionUri, 'media')
                ]
            };

            const safeSetHtml = (html: string) => {
                try { webviewPanel.webview.html = html; } catch { /* panel disposed */ }
            };

            const render = async () => {
                try {
                    const model = await loadModel(document.uri);
                    const svg = renderSvg(model);
                    safeSetHtml(buildPreviewHtml({
                        webview: webviewPanel.webview,
                        extensionUri: this.context.extensionUri,
                        svg,
                        title: document.uri.path.split('/').pop() ?? 'AMOS Path Diagram',
                        objectCount: model.objects.length,
                        version: model.version
                    }));
                } catch (err) {
                    safeSetHtml(buildErrorHtml(String(err)));
                }
            };

            await render();

            // Re-render when the file on disk changes.
            // Wrapped in try/catch because RelativePattern(Uri) requires
            // VS Code ≥ 1.64 and may throw on older Windsurf builds.
            try {
                const dir = vscode.Uri.joinPath(document.uri, '..');
                const fileName = document.uri.path.split('/').pop() ?? '*.amw';
                const watcher = vscode.workspace.createFileSystemWatcher(
                    new vscode.RelativePattern(dir, fileName)
                );
                const handle = () => { void render(); };
                watcher.onDidChange(handle);
                watcher.onDidCreate(handle);
                webviewPanel.onDidDispose(() => watcher.dispose());
            } catch {
                // Watcher is optional – diagram already rendered above.
            }
        } catch (err) {
            // Absolute last resort: show error inside the panel instead of
            // letting VS Code propagate a "wrong format" notification.
            try {
                webviewPanel.webview.html = buildErrorHtml(
                    `AMOS preview failed: ${String(err)}`
                );
            } catch { /* panel already disposed */ }
        }
    }
}

export async function loadModel(uri: vscode.Uri): Promise<AmwModel> {
    // Use fs to read the raw bytes; vscode.workspace.fs.readFile returns a
    // Uint8Array which we'd just have to wrap in a Buffer anyway.
    const buffer = await fs.promises.readFile(uri.fsPath);
    return parseAmw(buffer);
}

function buildErrorHtml(message: string): string {
    const safe = message.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    return `<!doctype html><html><body style="font-family: sans-serif; padding: 16px;">
        <h3 style="color:#c00">Failed to render AMOS path diagram</h3>
        <pre style="white-space: pre-wrap;">${safe}</pre>
    </body></html>`;
}
