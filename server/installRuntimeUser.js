import mysql from 'mysql2/promise';
import { parse } from 'dotenv';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { createRuntimeUser } from './utils/runtimeUser.js';

async function install() {
    const env = new URL('.env', import.meta.url);
    const next = new URL('.env.local', import.meta.url);
    const source = await readFile(env, 'utf8');
    const previous = parse(source);
    if (previous.DB_NAME !== 'barangay_system' || previous.DB_USER !== 'root' ||
        !['127.0.0.1','localhost'].includes(previous.DB_HOST)) throw new Error('Unexpected configuration');
    const admin = await mysql.createConnection({host:'127.0.0.1', database:previous.DB_NAME,
        user:previous.DB_USER, password:previous.DB_PASSWORD});
    let created = false;
    try {
        const config = await createRuntimeUser(admin, previous.DB_NAME, 'fortune_app');
        created = true;
        const probe = await mysql.createConnection(config);
        try {
            const [[row]] = await probe.query('SELECT CURRENT_USER() AS account, COUNT(*) AS n FROM document_requesttable');
            if (row.account !== 'fortune_app@127.0.0.1') throw new Error('Unexpected account');
            await probe.query('SELECT COUNT(*) FROM payment_receipts');
        } finally { await probe.end(); }
        const updated = source.replace(/^DB_(HOST|USER|PASSWORD)=[^\r\n]*/gm,
            (_, key) => 'DB_' + key + '=' + config[key.toLowerCase()]);
        const check = parse(updated);
        if (check.DB_USER !== config.user || check.DB_PASSWORD !== config.password || check.DB_HOST !== config.host)
            throw new Error('Invalid configuration');
        await writeFile(next, updated, { flag:'wx', mode:0o600 });
        await rename(next, env);
        created = false;
        console.log('Verified local runtime account and installed configuration.');
    } finally {
        if (created) await admin.query("DROP USER 'fortune_app'@'127.0.0.1'");
        await admin.end();
    }
}
install().catch(error => { console.error('Provisioning failed', error.code || error.name); process.exitCode=1; });
