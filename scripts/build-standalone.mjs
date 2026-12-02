import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const cssText = fs.readFileSync(path.join(ROOT, 'src', 'styles.css'), 'utf8');
const safeCss = cssText.replace(/<\/style>/gi, '<\\/style>');

const linkRe = /<link\s+rel=["']stylesheet["']\s+href=["']\.?\/src\/styles\.css["']\s*\/?>/i;
const scriptRe = /<script\s+type=["']module["']\s+src=["']\.?\/src\/main\.ts["']><\/script>/i;

if (!linkRe.test(indexHtml) || !scriptRe.test(indexHtml)) {
  throw new Error('Could not locate stylesheet/script tags in index.html for standalone inlining.');
}

async function bundleEntry(entryFile) {
  const res = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', entryFile)],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    write: false,
  });
  return res.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
}

const distDir = path.join(ROOT, 'dist');
fs.mkdirSync(distDir, { recursive: true });

// 1. Standalone single-file Demo HTML (4 built-in public-domain / original decks)
const mainJs = await bundleEntry('main.ts');
const standaloneHtml = indexHtml
  .replace(linkRe, () => `<style>\n${safeCss}\n</style>`)
  .replace(scriptRe, () => `<script>\n${mainJs}\n</script>`);

const demoOutPath = path.join(distDir, 'float-words-demo.html');
fs.writeFileSync(demoOutPath, standaloneHtml, 'utf8');
console.log(`Built standalone single-file demo: ${demoOutPath} (${(Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(1)} KB)`);

// 2. Reusable ~83 KB data-injected shell template for zero-Node stamping
const shellJs = await bundleEntry('shellEntry.ts');
const shellHtml = indexHtml
  .replace(linkRe, () => `<style>\n${safeCss}\n</style>`)
  .replace(
    scriptRe,
    () => `<script id="fw-decks" type="application/json">__FW_DECKS_JSON__</script>\n    <script>\n${shellJs}\n</script>`,
  );

const shellOutPath = path.join(distDir, 'float-words-shell.html');
fs.writeFileSync(shellOutPath, shellHtml, 'utf8');
console.log(`Built reusable shell template: ${shellOutPath} (${(Buffer.byteLength(shellHtml, 'utf8') / 1024).toFixed(1)} KB)`);
