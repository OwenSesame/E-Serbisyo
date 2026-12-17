// Task Scheduler starts this entry point with the server directory as its working directory.
import { accessSync, appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:net';
import dotenv from 'dotenv';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const folder = join(process.env.LOCALAPPDATA, 'E-Serbisyo');
mkdirSync(folder, { recursive: true });
const log = join(folder, 'website-startup.log');
if (statSync(log, { throwIfNoEntry: false })?.size > 1024 * 1024) renameSync(log, log + '.old');
function record(message) {
    appendFileSync(log, new Date().toISOString() + ' PID ' + process.pid + ' ' + message + '\n');
}

try {
    accessSync('../client-vue/dist/index.html');
    accessSync('.env');
    dotenv.config({ quiet: true });
    const port = Number(process.env.PORT || 5000);
    if (!process.env.JWT_SECRET || !process.env.DB_NAME || process.env.NODE_ENV === 'test')
        throw Object.assign(new Error(), { code: 'CONFIGURATION' });
    const { default: db } = await import('./db.js');
    record('Waiting for MariaDB');
    const deadline = Date.now() + 120000;
    for (;;) {
        try {
            await db.promise().query('SELECT doc_type_id FROM document_templatetable LIMIT 1');
            break;
        } catch (err) {
            if (Date.now() >= deadline) throw err;
            await wait(3000);
        }
    }
    // Refuse to start alongside a manual server. Do not stop another listener.
    await new Promise((resolve, reject) => {
        const probe = createServer();
        probe.once('error', reject);
        probe.listen(port, () => probe.close(resolve));
    });
    await import('./server.js');
    const response = await fetch('http://127.0.0.1:' + port + '/api/requests/documents',
        { signal: AbortSignal.timeout(15000) });
    if (!response.ok || !Array.isArray(await response.json()))
        throw Object.assign(new Error(), { code: 'DOCUMENT_LIST_UNAVAILABLE' });
    record('Website ready on port ' + port);
} catch (err) {
    record('Startup failed: ' + (err.code || err.name));
    process.exit(1);
}
