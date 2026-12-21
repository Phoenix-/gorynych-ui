'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { webviewHtml } = require('./html.cjs');

function activate(context) {
  // The extension lives in apps/vscode; the workspace build lives at dist/webview.
  const dist = vscode.Uri.file(path.resolve(context.extensionPath, '..', '..', 'dist', 'webview'));

  function open(column = vscode.ViewColumn.Active) {
    const panel = vscode.window.createWebviewPanel('gorynychUi.fixture', 'Gorynych: Fixture Transcript', column, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [dist],
    });
    try {
      const html = fs.readFileSync(path.join(dist.fsPath, 'index.html'), 'utf8');
      panel.webview.html = webviewHtml(html, panel.webview.cspSource, relative =>
        panel.webview.asWebviewUri(vscode.Uri.joinPath(dist, ...relative.split('/'))).toString());
      context.subscriptions.push(panel);
    } catch (error) {
      panel.dispose();
      void vscode.window.showErrorMessage(`Gorynych UI could not load its webview build: ${error.message}`);
    }
  }

  context.subscriptions.push(vscode.commands.registerCommand('gorynychUi.openFixture', () => open()));
  if (context.extensionMode === vscode.ExtensionMode.Development && process.env.GORYNYCH_UI_TWO_PANELS === '1') {
    open(vscode.ViewColumn.One);
    open(vscode.ViewColumn.Beside);
  }
}

exports.activate = activate;
