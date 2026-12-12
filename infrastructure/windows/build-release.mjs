#!/usr/bin/env node
// Construit la publication autonome pour le serveur Windows (principe AkwabaHotels) : tout est compilé et
// rassemblé ici, sur le poste de build ; le serveur n'a besoin ni de Git, ni de pnpm, ni d'accès à npm.
//
//   node infrastructure/windows/build-release.mjs --storefront-url https://www.yianen.ci
//
// Produit release/yianen-AAAAMMJJ-HHMMSS/ (et le .zip à côté) :
//   api\        API NestJS compilée + node_modules de production (argon2 en binaire Windows x64)
//   worker\     worker compilé + node_modules de production
//   sites\storefront, sites\seller, sites\admin   sites Next.js autonomes (output standalone)
//   bin\        meilisearch.exe, WinSW-x64.exe
//   deploy\     scripts PowerShell d'installation et de mise à jour, web.config IIS
//   VERSION     commit, date, adresse de la boutique
//
// Options : --storefront-url (obligatoire : utilisée au build par l'espace vendeur), --out <dossier>,
//           --skip-build (réutilise les builds existants), --no-zip.
import { execFileSync } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MEILI_VERSION = 'v1.12.8';
const WINSW_VERSION = 'v2.12.0';
const SITES = ['storefront', 'seller', 'admin'];

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);
const storefrontUrl = opt('storefront-url');
if (!storefrontUrl || !/^https?:\/\/[^/]+$/.test(storefrontUrl)) throw new Error('--storefront-url https://www.<domaine> obligatoire (sans / final)');

const log = (...a) => console.log('[release]', ...a);
const run = (cmd, argv, extra = {}) => execFileSync(cmd, argv, { cwd: ROOT, stdio: 'inherit', ...extra, env: { ...process.env, ...extra.env } });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const outRoot = resolve(ROOT, opt('out', 'release'));
const out = join(outRoot, `yianen-${stamp}`);
mkdirSync(out, { recursive: true });

// 1. Compilation (le build Next fige NEXT_PUBLIC_STOREFRONT_URL dans l'espace vendeur)
if (!flag('skip-build')) {
  log('compilation…');
  run('pnpm', ['turbo', 'run', 'build', '--filter=@yianen/api', '--filter=@yianen/worker', ...SITES.map((s) => `--filter=@yianen/${s}`)],
    { env: { NEXT_PUBLIC_STOREFRONT_URL: storefrontUrl, NEXT_TELEMETRY_DISABLED: '1' } });
}

// 2. API et worker : dépendances de production seules, dossiers réels (pas de liens symboliques)
const argon2Version = JSON.parse(readFileSync(join(ROOT, 'node_modules/.pnpm/node_modules/@node-rs/argon2/package.json'), 'utf8')).version;
const cache = join(homedir(), '.cache', 'yianen-release');
mkdirSync(cache, { recursive: true });
const argon2Tgz = join(cache, `node-rs-argon2-win32-x64-msvc-${argon2Version}.tgz`);
if (!existsSync(argon2Tgz)) run('npm', ['pack', `@node-rs/argon2-win32-x64-msvc@${argon2Version}`, '--pack-destination', cache]);

for (const app of ['api', 'worker']) {
  log(`${app} : dépendances de production…`);
  const dest = join(out, app);
  run('pnpm', ['--filter', `@yianen/${app}`, 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted', dest]);
  for (const junk of ['src', 'test', 'eslint.config.mjs', 'jest.config.js', 'jest.e2e.config.js', 'tsconfig.json', 'tsconfig.build.json', 'node_modules/.bin']) rmSync(join(dest, junk), { recursive: true, force: true });
  // Binaire argon2 pour Windows x64 (le paquet choisit son binaire selon la plateforme à l'exécution)
  const nr = join(dest, 'node_modules', '@node-rs');
  if (existsSync(nr)) {
    for (const d of readdirSync(nr)) if (d.startsWith('argon2-') && d !== 'argon2-win32-x64-msvc') rmSync(join(nr, d), { recursive: true, force: true });
    const target = join(nr, 'argon2-win32-x64-msvc');
    mkdirSync(target, { recursive: true });
    run('tar', ['-xzf', argon2Tgz, '-C', target, '--strip-components=1']);
  }
  if (!existsSync(join(dest, 'dist', 'main.js'))) throw new Error(`${app} : dist/main.js absent`);
}
if (!existsSync(join(out, 'api', 'node_modules', '@yianen', 'database', 'dist', 'seed.cjs'))) throw new Error('database : dist/seed.cjs absent (pnpm --filter @yianen/database build)');

// 3. Sites Next.js autonomes. Le dossier standalone produit par pnpm est fait de liens symboliques
//    (node_modules/.pnpm) que ni un zip ni Windows ne reproduisent : il est mis à plat en node_modules classique.
function flattenPnpm(standaloneNodeModules, dest) {
  const store = join(standaloneNodeModules, '.pnpm');
  const pkgs = new Map(); // id → { name, dir, deps: Map(nom → id) }
  const idOf = (real) => { const rel = real.slice(store.length + 1); return rel.split(/[\\/]/)[0]; };
  for (const id of readdirSync(store)) {
    if (id === 'node_modules' || id.startsWith('.')) continue;
    const nm = join(store, id, 'node_modules');
    if (!existsSync(nm)) continue;
    const entries = [];
    for (const e of readdirSync(nm)) {
      if (e.startsWith('@')) for (const sub of readdirSync(join(nm, e))) entries.push(`${e}/${sub}`);
      else if (!e.startsWith('.')) entries.push(e);
    }
    let own = null;
    const deps = new Map();
    for (const name of entries) {
      const full = join(nm, name);
      if (lstatSync(full).isSymbolicLink()) deps.set(name, idOf(realpathSync(full)));
      else own = { name, dir: full };
    }
    if (own) pkgs.set(id, { ...own, deps });
  }
  // Une version par nom à la racine (la plus utilisée) ; les autres sont imbriquées chez leurs dépendants
  const uses = new Map();
  for (const p of pkgs.values()) for (const [n, id] of p.deps) uses.set(`${n} ${id}`, (uses.get(`${n} ${id}`) ?? 0) + 1);
  const top = new Map();
  for (const [id, p] of pkgs) {
    const cur = top.get(p.name);
    if (!cur || (uses.get(`${p.name} ${id}`) ?? 0) > (uses.get(`${p.name} ${cur}`) ?? 0)) top.set(p.name, id);
  }
  const place = (id, at, depth) => {
    const p = pkgs.get(id);
    if (!p || depth > 8) return;
    cpSync(p.dir, at, { recursive: true });
    for (const [n, depId] of p.deps) if (top.get(n) !== depId) place(depId, join(at, 'node_modules', n), depth + 1);
  };
  for (const [name, id] of top) place(id, join(dest, name), 0);
  return top.size;
}

for (const site of SITES) {
  log(`site ${site}…`);
  const app = join(ROOT, 'apps', site);
  const standalone = join(app, '.next', 'standalone');
  const appDir = join(standalone, 'apps', site);
  if (!existsSync(join(appDir, 'server.js'))) throw new Error(`${site} : build standalone absent`);
  const dest = join(out, 'sites', site);
  mkdirSync(dest, { recursive: true });
  for (const f of ['server.js', 'package.json']) cpSync(join(appDir, f), join(dest, f));
  cpSync(join(appDir, '.next'), join(dest, '.next'), { recursive: true });
  cpSync(join(app, '.next', 'static'), join(dest, '.next', 'static'), { recursive: true });
  if (existsSync(join(app, 'public'))) cpSync(join(app, 'public'), join(dest, 'public'), { recursive: true });
  const n = flattenPnpm(join(standalone, 'node_modules'), join(dest, 'node_modules'));
  // sharp (optimisation d'images Next) n'est pas utilisé et ses binaires sont ceux du poste de build
  for (const junk of ['sharp', '@img']) rmSync(join(dest, 'node_modules', junk), { recursive: true, force: true });
  const links = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isSymbolicLink()) links.push(join(d, e.name)); else if (e.isDirectory()) walk(join(d, e.name)); } };
  walk(dest);
  if (links.length) throw new Error(`${site} : liens symboliques restants (${links.slice(0, 3).join(', ')})`);
  if (!existsSync(join(dest, 'node_modules', 'next', 'package.json'))) throw new Error(`${site} : next absent`);
  log(`site ${site} : ${n} paquets`);
}

// 4. Exécutables Windows (téléchargés une fois, gardés en cache)
async function download(url, file) {
  if (existsSync(file) && statSync(file).size > 0) return;
  log(`téléchargement ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url} : ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(`${file}.part`));
  cpSync(`${file}.part`, file);
  rmSync(`${file}.part`);
}
const meili = join(cache, `meilisearch-${MEILI_VERSION}-windows-amd64.exe`);
const winsw = join(cache, `WinSW-${WINSW_VERSION}-x64.exe`);
await download(`https://github.com/meilisearch/meilisearch/releases/download/${MEILI_VERSION}/meilisearch-windows-amd64.exe`, meili);
await download(`https://github.com/winsw/winsw/releases/download/${WINSW_VERSION}/WinSW-x64.exe`, winsw);
mkdirSync(join(out, 'bin'), { recursive: true });
cpSync(meili, join(out, 'bin', 'meilisearch.exe'));
cpSync(winsw, join(out, 'bin', 'WinSW-x64.exe'));

// 5. Scripts d'installation
const deploySrc = join(ROOT, 'infrastructure', 'windows');
cpSync(deploySrc, join(out, 'deploy'), { recursive: true, filter: (p) => !p.endsWith('build-release.mjs') });

// 6. Version
let commit = 'inconnu';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim(); } catch { /* hors dépôt */ }
const dirty = (() => { try { return execFileSync('git', ['status', '--porcelain'], { cwd: ROOT }).toString().trim() ? ' (modifications non validées)' : ''; } catch { return ''; } })();
writeFileSync(join(out, 'VERSION'), [`YIANEN MARKETPLACE`, `publication ${stamp}`, `commit ${commit}${dirty}`, `boutique ${storefrontUrl}`, `meilisearch ${MEILI_VERSION}`, `winsw ${WINSW_VERSION}`, ''].join('\r\n'));

// 7. Archive
if (!flag('no-zip')) {
  log('archive…');
  rmSync(`${out}.zip`, { force: true });
  run('zip', ['-qr', '-X', `${out}.zip`, `yianen-${stamp}`], { cwd: outRoot });
}
log(`publication prête : ${out}${flag('no-zip') ? '' : ` (+ .zip)`}`);
