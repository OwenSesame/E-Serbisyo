import { readFile } from 'node:fs/promises';
import { legacyPayment } from './legacyPayment.js';

export async function migratePayments(connection) {
    const ddl = await readFile(new URL('../../database/payment_receipts.sql', import.meta.url), 'utf8');
    await connection.query(ddl);
    await connection.beginTransaction();
    try {
        const [requests] = await connection.query(`
            SELECT r.request_id, r.or_number FROM document_requesttable r
            LEFT JOIN payment_receipts p ON p.request_id = r.request_id
            WHERE p.request_id IS NULL AND r.or_number <> ''
              AND NOT EXISTS (SELECT 1 FROM document_requesttable other
                  WHERE other.or_number = r.or_number AND other.request_id <> r.request_id)
            FOR UPDATE`);
        let imported = 0;
        for (const request of requests) {
            const payment = await legacyPayment(connection, request);
            if (!payment.auditId || !payment.payment_date || payment.amount_paid == null) continue;
            await connection.query(`INSERT INTO payment_receipts
                (request_id, audit_id, or_number, cashier_id, cashier_name, amount_paid, paid_at)
                SELECT ?, log_id, ?, user_id, ?, ?, timestamp FROM audits_logstable WHERE log_id = ?`,
                [request.request_id, request.or_number, payment.staff_name, payment.amount_paid, payment.auditId]);
            imported++;
        }
        await connection.commit();
        return imported;
    } catch (error) {
        await connection.rollback();
        throw error;
    }
}
