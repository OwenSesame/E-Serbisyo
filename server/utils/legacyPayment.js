// Require one payment event matching both the request and receipt number.
export async function legacyPayment(pool, receipt) {
    const suffix = `, request #${receipt.request_id}, OR #${receipt.or_number}`;
    const [events] = await pool.query(`
        SELECT a.log_id, a.user_id, a.details, DATE_FORMAT(a.timestamp, '%Y-%m-%d') AS payment_date, NULLIF(TRIM(o.full_name), '') AS full_name
        FROM audits_logstable a LEFT JOIN Barangay_OfficialsTable o ON o.official_id = a.user_id
        WHERE a.action_type = 'Payment & OR Generated' AND (
            RIGHT(a.details, CHAR_LENGTH(?)) = ?
            OR (LOCATE(CONCAT(' generated OR #', ?, ' for '), a.details) > 0
                AND LOCATE(CONCAT(' Request #', ?, ' ('), a.details) > 0)
        ) LIMIT 2`, [suffix, suffix, receipt.or_number, receipt.request_id]);
    const event = receipt.or_number && events.length === 1 ? events[0] : null;
    const amount = event?.details.match(/(?:^Received |payment \()₱(\d+(?:\.\d{1,2})?)(?: for |\) and generated OR #)/i);
    return {
        auditId: event?.log_id,
        cashierId: event?.user_id,
        payment_date: event?.payment_date ?? null,
        amount_paid: amount?.[1] ?? null,
        staff_name: event?.full_name ?? null
    };
}
