// Execute un fichier SQL sur la base Supabase et affiche un resume compact.
// Usage : node scripts/run-sql-tests.mjs [fichier.sql] [--detail]
// Variables : SUPABASE_DB_HOST, SUPABASE_DB_USER, SUPABASE_DB_PASSWORD (+ SUPABASE_DB_PORT, SUPABASE_DB_NAME, SUPABASE_DB_SSL=off)
import pg from 'pg';
import { existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const detail = args.includes('--detail');
const file = args.find((a) => !a.startsWith('--')) || 'supabase/tests/security_tests.sql';

const { SUPABASE_DB_HOST: host, SUPABASE_DB_USER: user, SUPABASE_DB_PASSWORD: password } = process.env;
if (!host || !user || !password) {
  console.error('Variables manquantes : SUPABASE_DB_HOST, SUPABASE_DB_USER, SUPABASE_DB_PASSWORD.');
  process.exit(2);
}
if (!existsSync(file)) {
  console.error(`Fichier introuvable : ${file}`);
  process.exit(2);
}

const client = new pg.Client({
  host,
  port: Number(process.env.SUPABASE_DB_PORT || 5432),
  user,
  password,
  database: process.env.SUPABASE_DB_NAME || 'postgres',
  ssl: process.env.SUPABASE_DB_SSL === 'off' ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 120000,
});

let results;
try {
  await client.connect();
  console.log(`Connecte. Execution de ${file} ...`);
  results = await client.query(readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`\nERREUR : ${err.message}`);
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED/.test(String(err.code) + err.message)) {
    console.error("Verifie l'hote du Session pooler (Supabase > Connect > Session pooler) et ta connexion internet.");
  } else if (/password|authentication|Tenant or user/i.test(err.message)) {
    console.error('Verifie le mot de passe de la base (Supabase > Settings > Database) et le nom dutilisateur postgres.<ref-projet>.');
  }
  process.exit(2);
} finally {
  await client.end().catch(() => {});
}

const last = Array.isArray(results) ? results[results.length - 1] : results;
const rows = last?.rows ?? [];
const isTests = rows.length > 0 && 'resultat' in rows[0] && 'attendu' in rows[0];

if (!isTests) {
  if (rows.length) console.table(rows);
  else console.log('Termine (aucune ligne retournee).');
  process.exit(0);
}

const summary = rows.find((r) => Number(r['#']) === 0);
const failed = rows.filter((r) => Number(r['#']) !== 0 && r.resultat === 'ECHEC');
const passed = rows.filter((r) => Number(r['#']) !== 0 && r.resultat === 'OK');

console.log('');
console.log(`RESULTAT : ${summary ? summary.obtenu : '?'}  ->  ${summary ? summary.resultat : '?'}`);
if (failed.length) {
  console.log(`\n${failed.length} ECHEC(S) :`);
  for (const r of failed) {
    console.log(`  #${r['#']}  ${r.test}\n       attendu : ${r.attendu}\n       obtenu  : ${r.obtenu}`);
  }
} else {
  console.log('Aucun echec.');
}
if (detail) {
  console.log('\nTests reussis :');
  for (const r of passed) console.log(`  OK  #${r['#']}  ${r.test}`);
}
process.exit(summary && summary.resultat === 'OK' && !failed.length ? 0 : 1);