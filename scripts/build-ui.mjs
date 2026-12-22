import { createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = process.env.ACPIRA_UI_ROOT
  ? resolve(process.env.ACPIRA_UI_ROOT)
  : join(repo, 'vendor', 'acpira');
const requireUpstream = createRequire(join(upstream, 'package.json'));
const load = async (name) => import(pathToFileURL(requireUpstream.resolve(name)).href);
let vite, react, tailwind;
try {
  [vite, react, tailwind] = await Promise.all([
    load('vite'),
    load('@vitejs/plugin-react'),
    load('@tailwindcss/vite'),
  ]);
} catch (error) {
  console.error(
    `Cannot load Acpira build dependencies from ${upstream}. Install its locked dependencies first.`,
    error.message,
  );
  process.exitCode = 1;
  process.exit();
}

const cssPath = (path) => path.replaceAll('\\', '/').replaceAll('"', '\\"');
const stylesheet = [
  `@import "${cssPath(join(upstream, 'packages/ui/styles/index.css'))}";`,
  `@source "${cssPath(join(upstream, 'packages/ui'))}";`,
  `@source "${cssPath(join(upstream, 'packages/shared'))}";`,
  `@source "${cssPath(join(repo, 'packages/ui'))}";`,
  'html,body,#root { height:100%; width:100%; margin:0; overflow:hidden; }',
  '.playground { height:100%; min-height:0; overflow:clip; display:flex; flex-direction:column; }',
  '.playground header { flex:none; display:flex; align-items:center; gap:1rem; padding:12px 20px; border-bottom:1px solid #8885; }',
  '.playground header span { opacity:.7; font-size:12px; }',
].join('\n');
const virtual = {
  name: 'playground-styles',
  resolveId(id) {
    if (id === 'virtual:playground-styles') return '\0playground-styles.js';
    if (id === 'virtual:playground-css') return '\0playground.css';
  },
  load(id) {
    if (id === '\0playground-styles.js')
      return [
        `import ${JSON.stringify(requireUpstream.resolve('@fontsource-variable/inter'))};`,
        `import ${JSON.stringify(requireUpstream.resolve('@fontsource-variable/geist'))};`,
        `import ${JSON.stringify(requireUpstream.resolve('katex/dist/katex.min.css'))};`,
        'import "virtual:playground-css";',
      ].join('\n');
    if (id === '\0playground.css') return stylesheet;
  },
};
const config = {
  configFile: false,
  root: join(repo, 'apps/playground'),
  base: './',
  plugins: [virtual, react.default(), tailwind.default()],
  resolve: {
    alias: [
      { find: /^\.\/useComposerDraft$/, replacement: join(repo, 'apps/playground/draft-adapter.ts') },
      { find: '@acpira-ui', replacement: join(upstream, 'packages/ui') },
      { find: '@acpira/shared', replacement: join(upstream, 'packages/shared') },
      { find: 'react-dom', replacement: dirname(requireUpstream.resolve('react-dom/package.json')) },
      { find: 'react', replacement: dirname(requireUpstream.resolve('react/package.json')) },
    ],
  },
  server: { host: '127.0.0.1', fs: { allow: [repo, upstream] } },
  build: { outDir: join(repo, 'dist/webview'), emptyOutDir: true },
};
if (process.argv.slice(2).some((arg) => arg !== '--serve')) {
  console.error('Usage: node scripts/build-ui.mjs [--serve]');
  process.exitCode = 1;
} else if (process.argv.includes('--serve')) {
  const server = await vite.createServer(config);
  await server.listen();
  server.printUrls();
} else {
  await vite.build(config);
  if (upstream === join(repo, 'vendor', 'acpira')) {
    const { execFileSync } = await import('node:child_process');
    execFileSync(process.execPath, [join(repo, 'scripts/check-attribution.mjs'), '--copy'], {
      stdio: 'inherit',
    });
  } else {
    console.warn(
      'Using an alternate Acpira checkout. This build has no verified notices and is for development only.',
    );
  }
}
