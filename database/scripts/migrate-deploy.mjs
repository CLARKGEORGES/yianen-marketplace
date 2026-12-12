// Applique les migrations de prisma/migrations sans le moteur natif de Prisma (aucun binaire à télécharger :
// utilisable sur le serveur Windows hors ligne). Compatible avec la table _prisma_migrations de Prisma :
// même nom, mêmes colonnes, même empreinte (SHA-256 du fichier migration.sql). `prisma migrate status`
// et `prisma migrate deploy` restent donc utilisables sur une base migrée par ce script, et inversement.
//
// Règles (identiques à `prisma migrate deploy`) :
//  - les migrations sont appliquées dans l'ordre de leur dossier, une seule fois ;
//  - une migration déjà appliquée dont le fichier a changé est signalée (avertissement, jamais réappliquée) ;
//  - une migration commencée et non terminée bloque tout : à régler à la main (sauvegarde puis correction).
//
// Variable : MIGRATION_DATABASE_URL (compte de migration), à défaut DATABASE_URL.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.MIGRATIONS_DIR ?? path.join(here, '..', 'prisma', 'migrations');
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL manquant');
const log = (...a) => console.log('[migrate]', ...a);

const conn = await mysql.createConnection({ uri: url, multipleStatements: true });
try {
  await conn.query(`CREATE TABLE IF NOT EXISTS \`_prisma_migrations\` (
    \`id\` VARCHAR(36) NOT NULL,
    \`checksum\` VARCHAR(64) NOT NULL,
    \`finished_at\` DATETIME(3) NULL,
    \`migration_name\` VARCHAR(255) NOT NULL,
    \`logs\` TEXT NULL,
    \`rolled_back_at\` DATETIME(3) NULL,
    \`started_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`applied_steps_count\` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  const [rows] = await conn.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM `_prisma_migrations`');
  const active = rows.filter((r) => !r.rolled_back_at);
  const failed = active.filter((r) => !r.finished_at);
  if (failed.length) {
    throw new Error(`Migration commencée et non terminée : ${failed.map((r) => r.migration_name).join(', ')}. `
      + 'Restaurer la sauvegarde d’avant la mise à jour, ou corriger la base puis marquer la migration (voir docs/DEPLOIEMENT_WINDOWS.md).');
  }
  const done = new Map(active.map((r) => [r.migration_name, r.checksum]));

  const names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  let applied = 0;
  for (const name of names) {
    const file = path.join(dir, name, 'migration.sql');
    if (!fs.existsSync(file)) continue;
    const sql = fs.readFileSync(file, 'utf8');
    const checksum = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (done.has(name)) {
      if (done.get(name) !== checksum) log(`ATTENTION : ${name} a été modifiée après avoir été appliquée (non réappliquée)`);
      continue;
    }
    const id = randomUUID();
    await conn.query('INSERT INTO `_prisma_migrations` (id, checksum, migration_name, started_at, applied_steps_count) VALUES (?, ?, ?, NOW(3), 0)', [id, checksum, name]);
    try {
      await conn.query(sql);
    } catch (e) {
      await conn.query('UPDATE `_prisma_migrations` SET logs = ? WHERE id = ?', [String(e?.message ?? e).slice(0, 60000), id]);
      throw new Error(`Échec de la migration ${name} : ${e?.message ?? e}`);
    }
    await conn.query('UPDATE `_prisma_migrations` SET finished_at = NOW(3), applied_steps_count = 1 WHERE id = ?', [id]);
    log(`appliquée : ${name}`);
    applied++;
  }
  log(applied ? `${applied} migration(s) appliquée(s)` : 'base déjà à jour');
} finally {
  await conn.end();
}
