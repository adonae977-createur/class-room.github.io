// Diagnostic de connexion : essaie le Session pooler (5432) et le Transaction pooler (6543).
import pg from 'pg';

const { DBH: host, DBU: user, DBP: password } = process.env;
const ssl = process.env.DBSSL === 'off' ? false : { rejectUnauthorized: false };
const passwords = [...new Set([password, password.trim()])];
const modes = [
  { port: Number(process.env.DBPORT1 || 5432), label: 'Session pooler (5432)' },
  { port: Number(process.env.DBPORT2 || 6543), label: 'Transaction pooler (6543)' },
];

for (const mode of modes) {
  for (const pw of passwords) {
    const note = pw === password ? 'mot de passe tel que saisi' : 'mot de passe sans espaces autour';
    const client = new pg.Client({ host, port: mode.port, user, password: pw, database: 'postgres', ssl, connectionTimeoutMillis: 15000 });
    try {
      await client.connect();
      const r = await client.query('select current_user as u');
      console.log(`${mode.label} [${note}] : OK (utilisateur ${r.rows[0].u})`);
    } catch (e) {
      console.log(`${mode.label} [${note}] : ECHEC - code ${e.code ?? '?'} - ${e.message}`);
    } finally {
      await client.end().catch(() => {});
    }
  }
}