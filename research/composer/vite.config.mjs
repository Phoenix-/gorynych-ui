import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = process.env.ACPIRA_ROOT ? resolve(process.env.ACPIRA_ROOT) : resolve(import.meta.dirname, '../../../acpira');
const req = createRequire(resolve(root, 'package.json'));
const react = (await import(pathToFileURL(req.resolve('@vitejs/plugin-react')).href)).default;
const tailwind = (await import(pathToFileURL(req.resolve('@tailwindcss/vite')).href)).default;
export default {
  root: import.meta.dirname, base: './', plugins: [react(), tailwind()],
  resolve: { alias: { '@acpira-root': root, '@acpira/shared': resolve(root, 'packages/shared'), 'react-dom': resolve(root, 'node_modules/react-dom'), react: resolve(root, 'node_modules/react') } },
  server: { fs: { allow: [root, import.meta.dirname] } },
  build: { outDir: 'dist', emptyOutDir: true },
};
