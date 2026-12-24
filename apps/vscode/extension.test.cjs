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
  let command, about;
  let commandId, serializer;
  const warnings = [];
  const fake = {
    workspace: { getConfiguration: () => ({ get: (_key, value) => value }) },
    Uri: {
      file: (fsPath) => ({ fsPath }),
      joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }),
    },
    ViewColumn: { Active: -1, One: 1, Beside: -2 },
    ExtensionMode: { Development: 2, Production: 1 },
    window: {
      showWarningMessage(text) {
        warnings.push(text);
      },
      registerWebviewPanelSerializer(viewType, value) {
        assert.equal(viewType, 'gorynychUi.session');
        serializer = value;
        return { dispose() {} };
      },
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
        if (id === 'gorynychUi.about') about = callback;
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
      if (request === './sidebar.cjs') return { registerSidebar: () => ({ updateStatus() {} }) };
      return request === 'vscode' ? fake : originalLoad.call(this, request, ...rest);
    };
    delete require.cache[require.resolve('./extension.cjs')];
    require('./extension.cjs').activate({
      extension: { packageJSON: { version: '1.2.3', main: './extension.cjs' } },
      extensionPath,
      extensionMode: mode,
      subscriptions,
    });
    return { panels, errors, subscriptions, about, command, commandId, dist, serializer, warnings };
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
  assert.equal(subscriptions.length, 8);
});
test('restoring a panel with invalid identity never attempts a connection', async (t) => {
  const { serializer, warnings, panels } = run(t, 1, undefined);
  let disposed = false;
  await serializer.deserializeWebviewPanel(
    {
      dispose() {
        disposed = true;
      },
    },
    { agent: 'test', cwd: '/ignored' },
  );
  assert.equal(disposed, true);
  assert.match(warnings[0], /Missing session identity/);
  assert.equal(panels.length, 0);
});
for (const offline of [false, true])
  test('restore against fresh catalog, initially offline=' + offline, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { serializer, warnings, panels, dist, subscriptions } = run(t, 1, undefined);
    const client = path.join(dist, '..', 'client');
    for (const name of ['gorynych', 'session-state'])
      fs.mkdirSync(path.join(client, name), { recursive: true });
    fs.writeFileSync(path.join(client, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(
      path.join(client, 'session-state', 'index.js'),
      `
    export const createSessionStore=()=>({reset(){},get(){return null}});
  `,
    );
    fs.writeFileSync(
      path.join(client, 'gorynych', 'observer.js'),
      `
    let offline=${offline};
    export async function observe(bridge,req,signal,emit){
      if(req.kind==='list'&&offline){offline=false;throw Error('catalog unavailable');}
      if(req.kind==='list') return emit({rows:[{agent:'alpha',session:{sessionId:'s',cwd:'/fresh',title:'Current'}}]});
      if(req.cwd!=='/fresh'||bridge.agent!=='alpha'||req.kind!=='watch')throw Error('wrong restore');
      emit({type:'snapshot',state:null});
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    }
  `,
    );
    const messages = [];
    const restored = {
      dispose() {
        assert.fail('restored panel closed');
      },
      visible: true,
      viewColumn: 2,
      onDidDispose(fn) {
        this.dispose = fn;
      },
      onDidChangeViewState() {},
      webview: {
        cspSource: 'https://local.example',
        asWebviewUri: () => 'https://local.example/example.js',
        onDidReceiveMessage(fn) {
          this.receive = fn;
        },
        postMessage(m) {
          messages.push(m);
          return Promise.resolve(true);
        },
      },
    };
    t.after(() => subscriptions.forEach((s) => s.dispose()));
    await serializer.deserializeWebviewPanel(restored, {
      agent: 'alpha',
      sessionId: 's',
      cwd: '/stale',
      blocks: ['ignored'],
    });
    assert.deepEqual(warnings, []);
    assert.equal(panels.length, 0);
    restored.webview.receive({ type: 'ready' });
    await new Promise((resolve) => setImmediate(resolve));
    if (offline) {
      assert.match(messages.at(-1).failure, /catalog unavailable/);
      t.mock.timers.tick(1000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(restored.title, 'Current');
    assert.equal(messages.at(-1).loaded, true);
    assert.equal(messages.at(-1).failure, undefined);
    assert.equal(messages.at(-1).state, null);
  });

test('About shows the installed version and both local logos without scripts', (t) => {
  const { panels, about } = run(t, 1, undefined, false);
  about();
  assert.equal(panels.length, 1);
  assert.equal(panels[0].options.enableScripts, false);
  assert.deepEqual(panels[0].options.localResourceRoots, []);
  assert.match(panels[0].webview.html, /v1\.2\.3/);
  assert.equal(panels[0].webview.html.match(/data:image\/svg\+xml;base64,/g).length, 2);
});
