// Applique, après `prisma migrate deploy`, ce que Prisma ne gère pas :
//  1. contraintes CHECK (sql/constraints.sql) — idempotent
//  2. triggers d'immuabilité sur les tables append-only — idempotent
//  3. droits du compte applicatif (APP_DB_USER) : pas d'UPDATE/DELETE sur les tables append-only
//
// Variables : MIGRATION_DATABASE_URL (compte DDL), APP_DB_USER (ex. yianen_app), APP_DB_HOST (défaut '%')
// Note AWS RDS : la création de triggers avec binlog actif exige log_bin_trust_function_creators=1
// dans le parameter group.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

export const APPEND_ONLY_TABLES = [
  'seller_validation_history', 'stock_movements', 'order_status_history', 'order_item_commissions',
  'payment_transactions', 'journal_entries', 'journal_entry_lines', 'wallet_entries',
  'payout_transactions', 'tracking_events', 'delivery_proofs', 'audit_logs', 'business_setting_history',
];

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL manquant');

const conn = await mysql.createConnection({ uri: url, multipleStatements: false });
const [[{ db }]] = await conn.query('SELECT DATABASE() AS db');
const log = (...a) => console.log('[apply-sql]', ...a);

// 1. CHECK
const raw = fs.readFileSync(path.join(here, '..', 'sql', 'constraints.sql'), 'utf8');
// Un bloc « -- @@ table » peut contenir plusieurs instructions : chacune est vérifiée et appliquée séparément.
const blocks = raw.split(/^-- @@.*$/m).slice(1).map((b) => b.replace(/^--.*$/gm, '').trim()).filter(Boolean)
  .flatMap((b) => b.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean));
let added = 0;
for (const stmt of blocks) {
  const name = stmt.match(/ADD CONSTRAINT `([^`]+)`/)[1];
  const [rows] = await conn.query(
    'SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = ? AND constraint_name = ?', [db, name]);
  if (rows.length) continue;
  await conn.query(stmt.replace(/;\s*$/, ''));
  added++;
}
log(`contraintes CHECK : ${added} ajoutée(s), ${blocks.length - added} déjà présente(s)`);

// 2. Triggers d'immuabilité
for (const t of APPEND_ONLY_TABLES) {
  for (const op of ['UPDATE', 'DELETE']) {
    const name = `trg_${t}_no_${op.toLowerCase()}`.slice(0, 64);
    await conn.query(`DROP TRIGGER IF EXISTS \`${name}\``);
    await conn.query(
      `CREATE TRIGGER \`${name}\` BEFORE ${op} ON \`${t}\` FOR EACH ROW ` +
      `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'YIANEN: table ${t} en ajout seul (${op} interdit)'`);
  }
}
log(`triggers d'immuabilité : ${APPEND_ONLY_TABLES.length * 2}`);

// 3. Droits du compte applicatif
const appUser = process.env.APP_DB_USER;
if (appUser) {
  const host = process.env.APP_DB_HOST ?? '%';
  const [tables] = await conn.query(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'", [db]);
  await conn.query(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM ?@?`, [appUser, host]).catch(() => {});
  for (const { t } of tables) {
    const privs = t === '_prisma_migrations' ? 'SELECT'
      : APPEND_ONLY_TABLES.includes(t) ? 'SELECT, INSERT' : 'SELECT, INSERT, UPDATE, DELETE';
    await conn.query(`GRANT ${privs} ON \`${db}\`.\`${t}\` TO ?@?`, [appUser, host]);
  }
  log(`droits appliqués à ${appUser}@${host} sur ${tables.length} tables`);
}

await conn.end();
