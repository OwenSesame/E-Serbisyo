import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

it('keeps private uploads, environment files and operational SQL rows out of the checkout', () => {
    const cwd = fileURLToPath(new URL('../../', import.meta.url));
    const files = existsSync(new URL('../../.git', import.meta.url)) ? execFileSync('git',['ls-files','-z'],{cwd,encoding:'utf8'}).split('\0') : [];
    expect(files.some(file => /(^|\/)uploads\/(?!\.gitkeep$)|(^|\/)\.env(?!\.example$)(\.|$)/i.test(file))).toBe(false);
    const sql = readFileSync(new URL('../../database/barangay_system.sql', import.meta.url),'utf8');
    const inserts = [...sql.matchAll(/(?:INSERT|REPLACE)\s+INTO\s+`?(\w+)/gi)].map(match => match[1]);
    expect(inserts).toEqual(['document_templatetable']);
});
