'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { webviewHtml } = require('./html.cjs');

function activate(context) {
  // The extension lives in apps/vscode; the workspace build lives at dist/webview.
  const dist = vscode.Uri.file(path.resolve(context.extensionPath, '..', '..', 'dist', 'webview'));

  function create(title, column = vscode.ViewColumn.Active) {
    const panel = vscode.window.createWebviewPanel(
      title ? 'gorynychUi.session' : 'gorynychUi.fixture',
      title || 'Gorynych: Fixture Transcript',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [dist],
      },
    );
    try {
      const html = fs.readFileSync(path.join(dist.fsPath, 'index.html'), 'utf8');
      const page = webviewHtml(html, panel.webview.cspSource, (relative) =>
        panel.webview.asWebviewUri(vscode.Uri.joinPath(dist, ...relative.split('/'))).toString(),
      );
      const smoke = title && demo && process.env.GORYNYCH_UI_SMOKE === '1';
      if (smoke)
        panel.webview.onDidReceiveMessage((message) => {
          if (message?.type !== 'smoke') return;
          fs.mkdirSync(context.logUri.fsPath, { recursive: true });
          fs.appendFileSync(
            path.join(context.logUri.fsPath, 'demo.jsonl'),
            JSON.stringify(message.data) + '\n',
          );
        });
      panel.webview.html = title
        ? page.replace(
            '<head>',
            '<head><meta name="gorynych-session">' + (smoke ? '<meta name="gorynych-smoke">' : ''),
          )
        : page;
      if (!title) context.subscriptions.push(panel);
      return panel;
    } catch (error) {
      panel.dispose();
      void vscode.window.showErrorMessage(
        `Gorynych UI could not load its webview build: ${error.message}`,
      );
      if (title) throw error;
    }
  }

  const open = (column) => create(undefined, column);
  const { registerSidebar } = require('./sidebar.cjs');
  const { editors } = require('./editors.cjs');
  const { pathToFileURL } = require('node:url');
  const root = path.resolve(context.extensionPath, '../../dist/client');
  const load = (name) => import(pathToFileURL(path.join(root, name)).href);
  const config = vscode.workspace.getConfiguration('gorynychUi');
  const installed =
    process.platform === 'win32' &&
    process.env.LOCALAPPDATA &&
    path.join(process.env.LOCALAPPDATA, 'Programs', 'Gorynych', 'Gorynych.Service.exe');
  const command =
    config.get('servicePath') ||
    (installed && fs.existsSync(installed) ? installed : 'Gorynych.Service');
  if (config.get('servicePath') && !path.isAbsolute(command))
    throw new Error('Gorynych requires an absolute service path');
  const agent = config.get('agent', 'codex-acp');
  const demo =
    context.extensionMode === vscode.ExtensionMode.Development && process.env.GORYNYCH_UI_DEMO === '1'
      ? require('./demo.cjs')
      : undefined;
  let show;
  async function list(signal) {
    if (demo) return demo.rows;
    const { observe } = await load('gorynych/observer.js');
    let rows;
    await observe(
      { agent, command },
      { kind: 'list', all: true },
      AbortSignal.any([signal, AbortSignal.timeout(120000)]),
      (event) => {
        rows = event.rows;
      },
    );
    return rows;
  }
  async function select(row, column) {
    if (!show) {
      const [{ observe }, { createSessionStore }] = await Promise.all([
        load('gorynych/observer.js'),
        load('session-state/index.js'),
      ]);
      show ??= editors(
        context,
        create,
        (r, signal, emit) =>
          demo
            ? demo.watch(r, signal, emit, createSessionStore)
            : observe(
                { command, agent: r.agent },
                { kind: 'watch', sessionId: r.session.sessionId, cwd: r.session.cwd },
                signal,
                emit,
              ),
        createSessionStore,
      );
    }
    return show(row, column);
  }
  registerSidebar(vscode, context, list, (row) => select(row));
  if (demo) {
    void select(demo.rows[0], vscode.ViewColumn.One).then(() =>
      select(demo.rows[1], vscode.ViewColumn.Beside),
    );
    void vscode.commands.executeCommand('workbench.view.extension.gorynychUi');
  }
  context.subscriptions.push(vscode.commands.registerCommand('gorynychUi.openFixture', () => open()));
  if (
    context.extensionMode === vscode.ExtensionMode.Development &&
    process.env.GORYNYCH_UI_TWO_PANELS === '1'
  ) {
    open(vscode.ViewColumn.One);
    open(vscode.ViewColumn.Beside);
  }
}

exports.activate = activate;
