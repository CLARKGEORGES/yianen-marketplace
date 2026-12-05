// Vérifie que les protections base de données sont actives (à lancer en CI après migrate + apply-sql + seed).
// Chaque cas DOIT échouer côté MySQL. Utilise le compte applicatif (DATABASE_URL).
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL });
let failures = 0;

async function mustFail(label, sql, params = [], expect = /./) {
  try {
    await conn.query(sql, params);
    console.error(`✗ ${label} : accepté alors qu'il devait être refusé`);
    failures++;
  } catch (e) {
    if (!expect.test(e.message)) { console.error(`✗ ${label} : erreur inattendue — ${e.message}`); failures++; }
    else console.log(`✓ ${label}`);
  }
}

await conn.beginTransaction();
try {
  const [[acc]] = await conn.query("SELECT id FROM financial_accounts WHERE code = '1300-BANK'");
  const [je] = await conn.query(
    "INSERT INTO journal_entries (public_id, entry_date, event_type, description, idempotency_key) VALUES ('01TESTJOURNAL0000000000000', NOW(3), 'TEST', 'test', 'verify-integrity')");
  const jeId = je.insertId;

  await mustFail('ligne de journal débit ET crédit', 'INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit) VALUES (?, ?, 100, 100)', [jeId, acc.id], /chk_journal_line_side/);
  await mustFail('ligne de journal négative', 'INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit) VALUES (?, ?, -5, 0)', [jeId, acc.id], /chk_journal_line_side/);
  await conn.query('INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit) VALUES (?, ?, 100, 0)', [jeId, acc.id]);
  await mustFail('modification d’une écriture comptable', 'UPDATE journal_entry_lines SET debit = 1 WHERE journal_entry_id = ?', [jeId], /UPDATE command denied|en ajout seul/);
  await mustFail('suppression d’une écriture comptable', 'DELETE FROM journal_entries WHERE id = ?', [jeId], /DELETE command denied|en ajout seul/);
  await mustFail('règle de commission à 150 %', "INSERT INTO commission_rules (public_id, rule_type, rate_percent, valid_from, created_by, updated_at) VALUES ('01TESTRULE0000000000000000', 'DEFAULT', 150, NOW(3), 1, NOW(3))", [], /chk_commission_rate/);
  await mustFail('règle CATEGORY sans catégorie', "INSERT INTO commission_rules (public_id, rule_type, rate_percent, valid_from, created_by, updated_at) VALUES ('01TESTRULE0000000000000001', 'CATEGORY', 10, NOW(3), 1, NOW(3))", [], /chk_commission_target/);
  await mustFail('modification d’une preuve de livraison', 'UPDATE delivery_proofs SET recipient_name = ? WHERE id > 0', ['x'], /UPDATE command denied|en ajout seul/);
  await mustFail('utilisateur sans email ni téléphone', "INSERT INTO users (public_id, updated_at) VALUES ('01TESTUSER0000000000000000', NOW(3))", [], /chk_user_identifier/);
} finally {
  await conn.rollback();
  await conn.end();
}

if (failures) { console.error(`${failures} protection(s) inactive(s)`); process.exit(1); }
console.log('Toutes les protections testées sont actives.');
