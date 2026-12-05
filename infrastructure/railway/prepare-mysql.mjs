// Préparation d'une base MySQL gérée (Railway) avant les migrations :
// création idempotente du compte applicatif (sans droits : apply-sql.mjs les attribue ensuite)
// et autorisation des triggers avec binlog actif.
import mysql from 'mysql2/promise';

const url = process.env.MIGRATION_DATABASE_URL;
const user = process.env.APP_DB_USER;
const password = process.env.APP_DB_PASSWORD;
if (!url || !user || !password) {
  console.error('MIGRATION_DATABASE_URL, APP_DB_USER et APP_DB_PASSWORD sont obligatoires');
  process.exit(1);
}
const conn = await mysql.createConnection(url);
try {
  await conn.query('SET GLOBAL log_bin_trust_function_creators = 1').catch((e) => console.warn(`log_bin_trust_function_creators : ${e.message}`));
  await conn.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [user, '%', password]);
  await conn.query('ALTER USER ?@? IDENTIFIED BY ?', [user, '%', password]);
  console.log(`Compte applicatif « ${user} » prêt`);
} finally {
  await conn.end();
}
