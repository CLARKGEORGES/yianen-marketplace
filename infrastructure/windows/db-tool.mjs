// Outil des scripts d'exploitation : effectifs des tables d'une base (contrôle des sauvegardes et des restaurations).
//   node db-tool.mjs counts --app <dossier api> --cnf <fichier d'options MySQL> --db <base>
// mysql2 est pris dans les node_modules de l'API publiée (aucune installation sur le serveur).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const [command] = args;
const app = opt('app');
const cnf = opt('cnf');
const db = opt('db');
if (command !== 'counts' || !app || !cnf || !db) { console.error('usage : counts --app <dossier api> --cnf <fichier> --db <base>'); process.exit(2); }

const mysql = createRequire(join(app, 'package.json'))('mysql2/promise');
const conf = Object.fromEntries(readFileSync(cnf, 'utf8').split(/\r?\n/).map((l) => l.match(/^(\w+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const conn = await mysql.createConnection({ host: conf.host ?? '127.0.0.1', port: Number(conf.port ?? 3306), user: conf.user, password: conf.password, database: db });
try {
  const [tables] = await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name", [db]);
  const out = {};
  for (const { t } of tables) {
    const [[row]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
    out[t] = Number(row.n);
  }
  process.stdout.write(JSON.stringify(out));
} finally {
  await conn.end();
}
