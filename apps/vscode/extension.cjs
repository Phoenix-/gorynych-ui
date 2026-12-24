'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { webviewHtml } = require('./html.cjs');

function activate(context) {
  // The VSIX mirrors the repository layout under its installation root.
  const base =
    context.extension.packageJSON.main === './apps/vscode/extension.cjs'
      ? context.extensionPath
      : path.resolve(context.extensionPath, '../..');
  const dist = vscode.Uri.file(path.resolve(base, 'dist', 'webview'));

  function create(title, column = vscode.ViewColumn.Active, restored) {
    const panel =
      restored ??
      vscode.window.createWebviewPanel(
        title ? 'gorynychUi.session' : 'gorynychUi.fixture',
        title || 'Gorynych: Fixture Transcript',
        column,
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [dist],
        },
      );
    if (restored) {
      panel.title = title;
      panel.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    }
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
  const root = path.resolve(base, 'dist/client');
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
    context.extensionMode === vscode.ExtensionMode.Development &&
    process.env.GORYNYCH_UI_DEMO === '1'
      ? require('./demo.cjs')
      : undefined;
  let show;
  async function list(signal) {
    if (demo) return demo.rows;
    const { observe } = await load('gorynych/observer.js');
    let rows;
    await observe(
      { agent, command },
      { kind: 'list', all: true, includeArchived: true },
      AbortSignal.any([signal, AbortSignal.timeout(120000)]),
      (event) => {
        rows = event.sharedRequests
          ? event.rows.map((row) => ({ ...row, sharedRequests: true }))
          : event.rows;
      },
    );
    return rows;
  }
  async function select(row, column, restored, waitForLoad = false) {
    if (!show) {
      const [{ observe }, { createSessionStore }] = await Promise.all([
        load('gorynych/observer.js'),
        load('session-state/index.js'),
      ]);
      show ??= editors(
        context,
        create,
        (r, signal, emit, inquiry) =>
          demo
            ? demo.watch(r, signal, emit, createSessionStore, inquiry)
            : observe(
                { command, agent: r.agent },
                {
                  kind: 'watch',
                  activity: true,
                  inquiry,
                  sessionId: r.session.sessionId,
                  cwd: r.session.cwd,
                },
                signal,
                emit,
              ),
        createSessionStore,
        async (adapter, id) =>
          (await catalog()).find((r) => r.agent === adapter && r.session.sessionId === id),
        async (row, text, signal, attachments) => {
          if (demo) return demo.submit(row, text);
          const { sendPrompt } = await load('gorynych/prompt.js');
          return sendPrompt({ command, agent: row.agent }, row.session, text, signal, attachments);
        },
        async (row, configId, value, signal) => {
          if (demo) return demo.configure(row, configId, value);
          const { setOption } = await load('gorynych/config.js');
          return setOption({ command, agent: row.agent }, row.session, configId, value, signal);
        },
        demo ? 'demo' : command,
        async (row, action, text, signal) => {
          if (demo) throw Error('Turn controls unavailable in the offline demo');
          const { control } = await load('gorynych/turn.js');
          return control({ command, agent: row.agent }, row.session, action, text, signal);
        },
        sidebar.updateStatus,
      );
    }
    if (!waitForLoad) return show(row, column, restored);
    return new Promise((resolve, reject) => show(row, column, restored, { resolve, reject }));
  }
  let listing;
  function catalog() {
    return (listing ??= list(new AbortController().signal).finally(() => {
      listing = undefined;
    }));
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('gorynychUi.about', () => {
      const logo = (theme) => fs.readFileSync(path.join(__dirname, 'logo-on-' + theme + '.svg'), 'base64');
      const panel = vscode.window.createWebviewPanel('gorynychUi.about', 'About Gorynych', vscode.ViewColumn.Active,
        { enableScripts: false, localResourceRoots: [] });
      panel.webview.html = `<!doctype html><html lang="en"><head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
        <style>
          body { display: grid; min-height: 100vh; place-content: center; text-align: center; }
          img { width: min(460px, 80vw); margin-bottom: 16px; }
          .dark, .vscode-dark .light, .vscode-high-contrast .light { display: none; }
          .vscode-dark .dark, .vscode-high-contrast .dark { display: inline; }
        </style></head><body><main>
          <img class="light" alt="Gorynych" src="data:image/svg+xml;base64,${logo('light')}">
          <img class="dark" alt="Gorynych" src="data:image/svg+xml;base64,${logo('dark')}">
          <p>Gorynych UI &middot; v${context.extension.packageJSON.version}</p>
        </main></body></html>`;
    }),
    vscode.commands.registerCommand('gorynychUi.drafts', async () => {
      const choices = [];
      for (const key of context.workspaceState.keys()) {
        if (!key.startsWith('composer.v1.')) continue;
        const [endpoint, adapter, id] = JSON.parse(key.slice('composer.v1.'.length));
        if (endpoint !== (demo ? 'demo' : command)) continue;
        choices.push({ label: adapter, description: id, adapter, id });
      }
      if (!choices.length)
        return vscode.window.showInformationMessage('No drafts saved for this workspace.');
      const item = await vscode.window.showQuickPick(choices, {
        placeHolder: 'Open a saved draft',
        matchOnDescription: true,
      });
      if (item)
        await select({ agent: item.adapter, session: { sessionId: item.id }, recover: true });
    }),
    vscode.commands.registerCommand('gorynychUi.follow', async () => {
      const picked = await vscode.window.showQuickPick(
        catalog().then((rows) =>
          rows
            .filter((row) => !row.session._meta?.['gorynych/archived'])
            .map((row) => ({
              label: row.session.title || row.session.sessionId,
              description: row.agent,
              detail: row.session.sessionId + ' · ' + row.session.cwd,
              row,
            })),
        ),
        {
          placeHolder: 'Filter by title, agent, session ID or directory',
          matchOnDescription: true,
          matchOnDetail: true,
        },
      );
      if (picked) await select(picked.row);
    }),
    vscode.commands.registerCommand('gorynychUi.reconnect', () => show?.reconnect()),
    vscode.window.registerWebviewPanelSerializer('gorynychUi.session', {
      async deserializeWebviewPanel(panel, state) {
        try {
          if (typeof state?.agent !== 'string' || typeof state?.sessionId !== 'string')
            throw Error('Missing session identity');
          // Register the panel before discovery so a temporary outage cannot dispose it.
          await select(
            { agent: state.agent, session: { sessionId: state.sessionId } },
            panel.viewColumn,
            panel,
          );
        } catch (error) {
          panel.dispose();
          void vscode.window.showWarningMessage(
            'Gorynych could not restore a session. ' + String(error.message || error),
          );
        }
      },
    }),
  );
  const sidebar = registerSidebar(
    vscode,
    context,
    list,
    (row, column) => select(row, column),
    demo
      ? undefined
      : {
          watch: async (signal, emit) => {
            const { watchLibrary } = await load('gorynych/catalog.js');
            return watchLibrary({ agent, command }, signal, emit);
          },
          change: async (adapter, service, action) => {
            if (!vscode.workspace.isTrusted) throw Error('Trusted workspace required');
            const { changeLibrary } = await load('gorynych/catalog.js');
            return changeLibrary(
              { agent: adapter, command },
              service,
              action,
              AbortSignal.timeout(30000),
            );
          },
        },
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('gorynychUi.revealSession', () =>
      sidebar.reveal(show?.activeRow()),
    ),
  );
  require('./new-session.cjs').registerNewSession(
    vscode,
    context,
    async () => {
      if (demo) return ['demo', 'review'];
      const { discoverAgents } = await load('gorynych/observer.js');
      return discoverAgents({ command, agent }, AbortSignal.timeout(30000));
    },
    async (adapter, cwd, signal) => {
      if (demo) return demo.create(adapter, cwd);
      const { createSession } = await load('gorynych/config.js');
      return createSession(
        { command, agent: adapter },
        cwd,
        AbortSignal.any([signal, AbortSignal.timeout(150000)]),
        async (created) => {
          const row = {
            agent: adapter,
            session: { sessionId: created.sessionId, cwd },
            configOptions: created.configOptions,
          };
          // Keep the creator attached until the observer owns this draft.
          await select(row, undefined, undefined, true);
        },
      );
    },
    async (row) => {
      await select(row);
      void vscode.commands.executeCommand('gorynychUi.refresh');
    },
  );
  if (demo) {
    void select(demo.rows[0], vscode.ViewColumn.One).then(() =>
      select(demo.rows[1], vscode.ViewColumn.Beside),
    );
    void vscode.commands.executeCommand('workbench.view.extension.gorynychUi');
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('gorynychUi.openFixture', () => open()),
  );
  if (
    context.extensionMode === vscode.ExtensionMode.Development &&
    process.env.GORYNYCH_UI_TWO_PANELS === '1'
  ) {
    open(vscode.ViewColumn.One);
    open(vscode.ViewColumn.Beside);
  }
}

exports.activate = activate;
