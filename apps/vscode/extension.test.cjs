'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

function run(t, mode, flag, hasBuild = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gorynych-ui-vscode-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const extensionPath = path.join(root, 'apps', 'vscode');
  const dist = path.join(root, 'dist', 'webview');
  fs.mkdirSync(extensionPath, { recursive: true });
  if (hasBuild) {
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(
      path.join(dist, 'index.html'),
      '<head><script src="./assets/example.js"></script></head>',
    );
  }
  const panels = [];
  const errors = [];
  const subscriptions = [];
  let command;
  let commandId;
  const fake = {
    workspace: { getConfiguration: () => ({ get: (_key, value) => value }) },
    Uri: {
      file: (fsPath) => ({ fsPath }),
      joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }),
    },
    ViewColumn: { Active: -1, One: 1, Beside: -2 },
    ExtensionMode: { Development: 2, Production: 1 },
    window: {
      createWebviewPanel(type, title, column, options) {
        const panel = {
          type,
          title,
          column,
          options,
          disposed: false,
          webview: {
            cspSource: 'https://local.example',
            asWebviewUri: (uri) => `https://local.example/${uri.fsPath.replace(/\\/g, '/')}`,
          },
          dispose() {
            this.disposed = true;
          },
        };
        panels.push(panel);
        return panel;
      },
      showErrorMessage(message) {
        errors.push(message);
      },
    },
    commands: {
      registerCommand(id, callback) {
        commandId = id;
        command = callback;
        return { dispose() {} };
      },
    },
  };
  const originalLoad = Module._load;
  const originalDemo = process.env.GORYNYCH_UI_DEMO;
  const originalFlag = process.env.GORYNYCH_UI_TWO_PANELS;
  try {
    delete process.env.GORYNYCH_UI_DEMO;
    if (flag === undefined) delete process.env.GORYNYCH_UI_TWO_PANELS;
    else process.env.GORYNYCH_UI_TWO_PANELS = flag;
    Module._load = function (request, ...rest) {
      if (request === './sidebar.cjs') return { registerSidebar() {} };
      return request === 'vscode' ? fake : originalLoad.call(this, request, ...rest);
    };
    delete require.cache[require.resolve('./extension.cjs')];
    require('./extension.cjs').activate({ extensionPath, extensionMode: mode, subscriptions });
    return { panels, errors, subscriptions, command, commandId, dist };
  } finally {
    Module._load = originalLoad;
    if (originalDemo !== undefined) process.env.GORYNYCH_UI_DEMO = originalDemo;
    if (originalFlag === undefined) delete process.env.GORYNYCH_UI_TWO_PANELS;
    else process.env.GORYNYCH_UI_TWO_PANELS = originalFlag;
  }
}

test('dev flag opens independent native panels and command opens another', (t) => {
  const { panels, command, commandId, dist, subscriptions } = run(t, 2, '1');
  assert.equal(commandId, 'gorynychUi.openFixture');
  assert.deepEqual(
    panels.map((panel) => panel.column),
    [1, -2],
  );
  assert.notEqual(panels[0], panels[1]);
  assert.notEqual(panels[0].webview, panels[1].webview);
  for (const panel of panels) {
    assert.match(panel.webview.html, /connect-src 'none'/);
    assert.equal(panel.options.enableScripts, true);
    assert.deepEqual(
      panel.options.localResourceRoots.map((uri) => uri.fsPath),
      [dist],
    );
    assert.ok(subscriptions.includes(panel));
  }
  panels[0].dispose();
  assert.equal(panels[1].disposed, false);
  command();
  assert.equal(panels.length, 3);
  assert.equal(panels[2].column, -1);
  assert.equal(panels[2].disposed, false);
  assert.match(panels[2].webview.html, /Content-Security-Policy/);
});

test('automatic panels require development mode and the exact flag', (t) => {
  assert.equal(run(t, 2, undefined).panels.length, 0);
  assert.equal(run(t, 1, '1').panels.length, 0);
  assert.equal(run(t, 2, 'true').panels.length, 0);
});

test('a missing build disposes failed panels and reports actionable errors', (t) => {
  const { panels, errors, subscriptions } = run(t, 2, '1', false);
  assert.equal(panels.length, 2);
  assert.ok(panels.every((panel) => panel.disposed));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /could not load its webview build/);
  assert.equal(subscriptions.length, 1);
});
