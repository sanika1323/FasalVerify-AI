// FasalVerify AI frontend build — works offline.
// Bundles src/ with esbuild and compiles Tailwind CSS v4 by scanning source files for class candidates.
// Usage: node build.mjs [--watch]
// Module resolution: ./node_modules first (after `npm install`), then NODE_PATH (e.g. a shared tools directory).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const nodePaths = [path.join(root, 'node_modules'), ...(process.env.NODE_PATH || '').split(path.delimiter), '/opt/npm-tools/node_modules'].filter(p => p && fs.existsSync(p));
const req = createRequire(path.join(nodePaths[0] || root, 'noop.js'));
const resolvePkg = (name) => { for (const p of nodePaths) { const f = path.join(p, name); if (fs.existsSync(f)) return f; } throw new Error(`Cannot find package ${name}. Run npm install.`); };

const esbuild = await import(pathToFileURL(path.join(resolvePkg('esbuild'), 'lib', 'main.js')).href);
const twBase = resolvePkg('tailwindcss');
const { compile } = await import(pathToFileURL(path.join(twBase, 'dist', 'lib.mjs')).href);

const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out); else if (/\.(tsx?|html)$/.test(e.name)) out.push(f);
  }
  return out;
}

async function buildCss() {
  const css = fs.readFileSync(path.join(root, 'src', 'styles.css'), 'utf8');
  const compiler = await compile(css, {
    base: root,
    loadStylesheet: async (id, base) => {
      let file;
      if (id === 'tailwindcss') file = path.join(twBase, 'index.css');
      else if (id.startsWith('tailwindcss/')) file = path.join(twBase, id.slice('tailwindcss/'.length));
      else file = path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf8') };
    },
  });
  const candidates = new Set();
  for (const f of [...walk(path.join(root, 'src')), path.join(root, 'index.html')]) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/[A-Za-z0-9_\-:\/\.\[\]#%()!@,'=&>*+~]+/g)) {
      const tok = m[0].replace(/^['"`]+|['"`,;]+$/g, '');
      if (tok.length > 1 && tok.length < 120) candidates.add(tok);
    }
  }
  return compiler.build([...candidates]);
}

async function buildAll() {
  const t0 = Date.now();
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
  const result = await esbuild.build({
    entryPoints: [path.join(root, 'src', 'main.tsx')],
    bundle: true, minify: !watch, sourcemap: watch ? 'inline' : false, format: 'esm', target: ['es2020'],
    outfile: path.join(dist, 'assets', 'app.js'), jsx: 'automatic', loader: { '.svg': 'text' },
    nodePaths, define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') }, logLevel: 'warning',
    metafile: true,
  });
  const css = await buildCss();
  fs.writeFileSync(path.join(dist, 'assets', 'app.css'), css);
  const v = Date.now().toString(36);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replaceAll('__V__', v);
  fs.writeFileSync(path.join(dist, 'index.html'), html);
  fs.cpSync(path.join(root, 'public'), path.join(dist, 'assets'), { recursive: true });
  copyCesium();
  copyMaplibre();
  const kb = (fs.statSync(path.join(dist, 'assets', 'app.js')).size / 1024).toFixed(0);
  console.log(`built in ${Date.now() - t0} ms · app.js ${kb} KB · app.css ${(css.length / 1024).toFixed(0)} KB`);
  return result;
}

// CesiumJS (3D globe) is loaded at runtime from /cesium/Cesium.js, so the main bundle stays small and the
// engine is only downloaded when the Earth Explorer opens. Copy its prebuilt files once per version.
function copyCesium() {
  const src = path.join(root, 'node_modules', 'cesium', 'Build', 'Cesium');
  const out = path.join(dist, 'cesium');
  if (!fs.existsSync(path.join(src, 'Cesium.js'))) {
    if (!fs.existsSync(path.join(out, 'Cesium.js'))) console.warn('! CesiumJS is not installed (run `npm install` in frontend/). The Earth Explorer will show an install notice.');
    return;
  }
  const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'cesium', 'package.json'), 'utf8')).version;
  const marker = path.join(out, '.version');
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === version) return;
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });
  fs.writeFileSync(marker, version);
  console.log(`copied CesiumJS ${version} to dist/cesium`);
}

// MapLibre GL JS (2D GIS map) is loaded at runtime from /maplibre/, like Cesium, so its workers and CSS stay separate.
function copyMaplibre() {
  const src = path.join(root, 'node_modules', 'maplibre-gl', 'dist');
  const out = path.join(dist, 'maplibre');
  if (!fs.existsSync(path.join(src, 'maplibre-gl.js'))) {
    if (!fs.existsSync(path.join(out, 'maplibre-gl.js'))) console.warn('! MapLibre GL JS is not installed (run `npm install` in frontend/). The GIS workspace will show an install notice.');
    return;
  }
  const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'maplibre-gl', 'package.json'), 'utf8')).version;
  const marker = path.join(out, '.version');
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === version) return;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const f of ['maplibre-gl.js', 'maplibre-gl.css']) fs.copyFileSync(path.join(src, f), path.join(out, f));
  fs.writeFileSync(marker, version);
  console.log(`copied MapLibre GL JS ${version} to dist/maplibre`);
}

await buildAll();
if (watch) {
  console.log('watching src/ …');
  let timer;
  fs.watch(path.join(root, 'src'), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(() => buildAll().catch(e => console.error(e.message)), 120); });
}
