import { randomBytes } from 'node:crypto';

// Table-level grants avoid wildcard database names and leave future tables private.
export async function createRuntimeUser(admin, schema, user) {
    const password = randomBytes(32).toString('hex');
    await admin.query("CREATE USER ?@'127.0.0.1' IDENTIFIED BY ?", [user, password]);
    try {
        const grants = {
            'SELECT, INSERT': ['audits_logstable', 'payment_receipts'],
            'SELECT, INSERT, UPDATE': ['resident_profiletable', 'barangay_officialstable',
                'document_requesttable', 'document_templatetable', 'queue_managementtable',
                'password_resettable', 'system_settingstable'],
            'SELECT, INSERT, UPDATE, DELETE': ['date_specific_limitstable', 'auth_sessions', 'auth_limits']
        };
        for (const [access, tables] of Object.entries(grants)) {
            for (const table of tables) {
                await admin.query("GRANT " + access + " ON ??.?? TO ?@'127.0.0.1'", [schema, table, user]);
            }
        }
        return { host: '127.0.0.1', user, password, database: schema };
    } catch (error) {
        await admin.query("DROP USER ?@'127.0.0.1'", [user]);
        throw error;
    }
}
