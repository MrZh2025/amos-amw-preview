// Extension entry point. Registers:
//   * The custom read-only editor for `.amw` files.
//   * `amwPreview.openToSide`     - opens the rendered diagram in a side panel.
//   * `amwPreview.showParsedJson` - dumps the parsed model as JSON for debug.

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { AmwEditorProvider, loadModel } from './editorProvider';
import { buildPreviewHtml } from './previewPanel';
import { renderSvg } from './renderer';
import { parseTextModel } from './textParser';
import { layoutModel } from './layoutEngine';
import { generateAmw } from './amwGenerator';

export function activate(context: vscode.ExtensionContext): void {
    const provider = new AmwEditorProvider(context);
    context.subscriptions.push(
        vscode.window.registerCustomEditorProvider(
            AmwEditorProvider.viewType,
            provider,
            {
                supportsMultipleEditorsPerDocument: false,
                webviewOptions: { retainContextWhenHidden: true }
            }
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('amwPreview.openToSide', async (resource?: vscode.Uri) => {
            const target = await resolveTargetUri(resource);
            if (!target) return;
            await openSidePreview(context, target);
        })
    );

    // ── New command: generate .amw from a text / Markdown file ────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('amwPreview.generateFromText', async (resource?: vscode.Uri) => {
            // Resolve which text file to use
            let target: vscode.Uri | undefined = resource;
            if (!target) {
                const active = vscode.window.activeTextEditor?.document.uri;
                const ext = active?.path.toLowerCase();
                if (active && (ext?.endsWith('.txt') || ext?.endsWith('.md'))) {
                    target = active;
                }
            }
            if (!target) {
                const picked = await vscode.window.showOpenDialog({
                    canSelectMany: false,
                    filters: { 'Text / Markdown': ['txt', 'md'] },
                    openLabel: '选择模型描述文件'
                });
                target = picked?.[0];
            }
            if (!target) return;

            try {
                // Read source file
                const rawBytes = await vscode.workspace.fs.readFile(target);
                const text = Buffer.from(rawBytes).toString('utf8');
                const stem = path.basename(target.fsPath, path.extname(target.fsPath));

                // Parse → layout → generate
                const parsed  = parseTextModel(text, stem);
                if (parsed.variables.size === 0) {
                    void vscode.window.showWarningMessage(
                        'AMOS 生成器：未在文件中检测到任何路径关系（格式示例：变量A -> 变量B）');
                    return;
                }

                const layout   = layoutModel(parsed);
                const amwBuf   = generateAmw(parsed, layout);

                // Write .amw to same directory
                const outPath  = path.join(path.dirname(target.fsPath), stem + '.amw');
                fs.writeFileSync(outPath, amwBuf);
                const outUri   = vscode.Uri.file(outPath);

                // Show side preview immediately
                await openSidePreview(context, outUri);

                void vscode.window.showInformationMessage(
                    `✅ 已生成 ${stem}.amw（${parsed.variables.size} 个变量，${parsed.paths.length} 条路径）`,
                    '打开文件'
                ).then(sel => {
                    if (sel === '打开文件') {
                        void vscode.commands.executeCommand('amwPreview.openToSide', outUri);
                    }
                });
            } catch (err) {
                void vscode.window.showErrorMessage(`AMOS 生成器错误：${String(err)}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('amwPreview.showParsedJson', async (resource?: vscode.Uri) => {
            const target = await resolveTargetUri(resource);
            if (!target) return;
            try {
                const model = await loadModel(target);
                const doc = await vscode.workspace.openTextDocument({
                    language: 'json',
                    content: JSON.stringify(model, null, 2)
                });
                await vscode.window.showTextDocument(doc, { preview: false });
            } catch (err) {
                void vscode.window.showErrorMessage(`AMOS preview: failed to parse — ${String(err)}`);
            }
        })
    );
}

export function deactivate(): void { /* nothing to do */ }

/**
 * Resolve which `.amw` file the command should target.
 *  1. Explicit URI argument (passed by the Explorer right-click menu).
 *  2. The active editor's document URI if it ends in `.amw`.
 *  3. Otherwise, prompt the user to pick one.
 */
async function resolveTargetUri(resource?: vscode.Uri): Promise<vscode.Uri | undefined> {
    if (resource) return resource;
    const active = vscode.window.activeTextEditor?.document.uri;
    if (active && active.path.toLowerCase().endsWith('.amw')) {
        return active;
    }
    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'AMOS Path Diagram': ['amw'] },
        openLabel: 'Preview'
    });
    return picked?.[0];
}

async function openSidePreview(context: vscode.ExtensionContext, uri: vscode.Uri): Promise<void> {
    const fileName = uri.path.split('/').pop() ?? 'AMOS Path Diagram';
    const panel = vscode.window.createWebviewPanel(
        'amwPreview.sidePreview',
        `Preview: ${fileName}`,
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [
                vscode.Uri.joinPath(context.extensionUri, 'media')
            ]
        }
    );

    const render = async () => {
        try {
            const model = await loadModel(uri);
            const svg = renderSvg(model);
            panel.webview.html = buildPreviewHtml({
                webview: panel.webview,
                extensionUri: context.extensionUri,
                svg,
                title: fileName,
                objectCount: model.objects.length,
                version: model.version
            });
        } catch (err) {
            panel.webview.html = `<!doctype html><body><pre style="color:#c00; padding:16px;">${String(err)}</pre></body>`;
        }
    };

    await render();

    const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), fileName)
    );
    const handle = () => { void render(); };
    watcher.onDidChange(handle);
    watcher.onDidCreate(handle);
    panel.onDidDispose(() => watcher.dispose());
}
