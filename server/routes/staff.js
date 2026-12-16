import { legacyPayment } from '../utils/legacyPayment.js';
import { sendNotificationEmail } from '../utils/mailer.js';
import { serializedTransaction } from '../utils/serializedTransaction.js';
import express from 'express';
import db from '../db.js';
import fs from 'fs';
import path from 'path';
import { verifyToken, requireRole } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply JWT verification and Staff/Admin RBAC to all routes in this file
router.use(verifyToken);
router.use(requireRole(['Staff', 'Admin']));

// 1. Fetch Pending and Ready to Print requests (Now includes ID Image!)
// 1. Fetch Pending and Ready to Print requests (Now includes requested_for_others, requested_for_name, authorization_proof)
router.get('/pending-requests', (req, res) => {
    const sql = `
        SELECT req.request_id, req.status, req.pick_up_date, req.date_requested, req.purpose, req.requirement_file, req.or_number,
               req.requested_for_others, req.requested_for_name, req.authorization_proof,
               res.first_name, res.last_name, res.id_proof_image, 
               doc.doc_name, doc.base_fee, q.daily_sequence_no
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        LEFT JOIN Queue_ManagementTable q ON req.request_id = q.request_id
        WHERE req.status IN ('Pending', 'Waiting for Printing', 'Ready for Pickup', 'Ready to Print')
        ORDER BY req.date_requested ASC
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        for (const row of results) {
            for (const [field,kind] of [['requirement_file','requirement'],['authorization_proof','authorization'],['id_proof_image','id']]) {
                const file = row[field];
                delete row[field];
                if (req.user.canReview && row.status === 'Pending' && file) row[field] = {
                    url: '/api/review-files/request/' + row.request_id + '/' + kind,
                    pdf: /\.pdf$/i.test(file)
                };
            }
        }
        res.json(results);
    });
}); 

// 2. Fetch full resident details to generate the printable certificate
router.get('/print-details/:id', (req, res) => {
    const sql = `
        SELECT req.request_id, req.date_requested, req.requested_for_others, req.requested_for_name,
               res.first_name, res.middle_name, res.last_name, res.addres_street, res.civil_status
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        WHERE req.request_id = ?
    `;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ message: "Document not found" });
        res.json(results[0]);
    });
});

// Helper: Generate a unique random OR code
const createRandomORCode = () => {
    const randomHex = Math.floor(100000 + Math.random() * 900000).toString(16).toUpperCase().padStart(6, '0');
    return `OR-${randomHex}`;
};

// PUT: Cashier / Staff receives payment and generates an Official Receipt (OR)
router.put('/generate-or/:id', async (req, res) => {
    const input = req.body?.orNumber;
    if (input != null && typeof input !== 'string') return res.status(400).json({ error: 'Invalid receipt number.' });
    const receipt = input?.trim().toUpperCase() || createRandomORCode();
    if (receipt.length > 100) return res.status(400).json({ error: 'Receipt numbers may contain up to 100 characters.' });
    const id = req.params.id;
    const official = req.user.id;
    const result = await serializedTransaction('receipts', async connection => {
        const [[row]] = await connection.query(`SELECT r.status, r.or_number, res.email_address, d.doc_name, d.base_fee
            FROM Document_RequestTable r JOIN Resident_ProfileTable res ON res.resident_id = r.resident_id
            JOIN Document_TemplateTable d ON d.doc_type_id = r.doc_type_id WHERE r.request_id = ? FOR UPDATE`, [id]);
        if (!row) return { status: 404, error: 'Request not found.' };
        if (row.status !== 'Ready for Pickup') return { status: 409, error: 'This document is not awaiting payment.' };
        if (row.or_number === receipt) return { repeated: true };
        if (row.or_number) return { status: 409, error: 'Payment has already been recorded.' };
        const [existing] = await connection.query(`SELECT request_id FROM Document_RequestTable WHERE or_number = ?
            UNION ALL SELECT request_id FROM payment_receipts WHERE or_number = ?`, [receipt, receipt]);
        if (existing.length) return { status: 409, error: 'This receipt number is already in use.' };
        await connection.query('UPDATE Document_RequestTable SET or_number = ? WHERE request_id = ?', [receipt, id]);
        const [audit] = await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
            [official, 'Payment & OR Generated', `Received ₱${row.base_fee} for ${row.doc_name}, request #${id}, OR #${receipt}`]);
        // Preserve the cashier and charged fee independently of mutable account and template rows.
        const [saved] = await connection.query(`INSERT INTO payment_receipts
            (request_id, audit_id, or_number, cashier_id, cashier_name, amount_paid, paid_at)
            SELECT ?, a.log_id, ?, o.official_id, NULLIF(TRIM(o.full_name), ''), ?, a.timestamp
            FROM audits_logstable a JOIN barangay_officialstable o ON o.official_id = a.user_id
            WHERE a.log_id = ? AND o.account_status = 'Active'`, [id, receipt, row.base_fee, audit.insertId]);
        if (saved.affectedRows !== 1) throw new Error('Could not record the cashier for this payment.');
        return row;
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    if (result.email_address) sendNotificationEmail(result.email_address, 'Official Receipt Issued - Barangay Fortune',
        `Your payment for ${result.doc_name} has been recorded. Present OR #${receipt} to collect your document.`);
    res.json({ message: 'Payment recorded.', or_number: receipt });
});

const previousStatuses = new Map([
    ['Waiting for Printing', ['Pending']],
    ['Ready for Pickup', ['Waiting for Printing', 'Ready to Print']],
    ['Released', ['Ready for Pickup']]
]);

router.put('/update-status/:id', async (req, res) => {
    const { status, orNumber } = req.body || {};
    const previous = previousStatuses.get(status);
    if (!previous) return res.status(400).json({ error: 'Invalid document status.' });
    const id = req.params.id;
    const outcome = await serializedTransaction('staff', async connection => {
        const [[row]] = await connection.query(`SELECT req.status, req.or_number, res.email_address, doc.doc_name, off.can_review
            FROM Document_RequestTable req JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
            JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
            JOIN Barangay_OfficialsTable off ON off.official_id = ? WHERE req.request_id = ? FOR UPDATE`, [req.user.id, id]);
        if (!row) return { status: 404, error: 'Request not found.' };
        if (status === 'Waiting for Printing' && req.user.role !== 'Admin' && !row.can_review)
            return { status: 403, error: 'Review permission is required.' };
        if (!previous.includes(row.status)) return { status: 409, error: 'The request is no longer at this step.' };
        if (status === 'Released' && (!row.or_number || typeof orNumber !== 'string' || row.or_number.toUpperCase() !== orNumber.trim().toUpperCase()))
            return { status: 400, error: 'Enter the official receipt issued for this request.' };
        if (status === 'Released') {
            const [conflicts] = await connection.query('SELECT request_id FROM Document_RequestTable WHERE or_number = ? AND request_id <> ? LIMIT 1', [row.or_number, id]);
            if (conflicts.length) return { status: 409, error: 'This receipt is linked to multiple requests. Ask the cashier to reconcile it before release.' };
        }
        const [update] = await connection.query(`UPDATE Document_RequestTable r
            LEFT JOIN Queue_ManagementTable q ON q.request_id = r.request_id
            SET r.status = ?, r.processed_by = ?, q.service_status = IF(? = 'Released', 'Completed', q.service_status)
            WHERE r.request_id = ? AND r.status = ?`, [status, req.user.id, status, id, row.status]);
        if (!update.affectedRows) return { status: 409, error: 'The request changed. Refresh the queue.' };
        await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
            [req.user.id, 'Process Document', `Request #${id} (${row.doc_name}): ${status}`]);
        return { row };
    });
    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
    if (outcome.row.email_address) sendNotificationEmail(outcome.row.email_address, 'Barangay document update', `Your request for ${outcome.row.doc_name} is now marked ${status}.`);
    res.json({ message: `Status successfully changed to ${status}` });
});

router.get('/print-data/:id', (req, res) => {
    const sql = `
        SELECT req.request_id, req.status, req.date_requested, req.purpose, req.requested_for_others, req.requested_for_name,
               res.first_name, res.last_name, res.middle_name, res.addres_street, res.civil_status,
               doc.doc_name, doc.base_fee
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        WHERE req.request_id = ?
    `;
    
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ error: "Document not found" });
        
        const docData = results[0];
        
        // Fetch current Barangay Captain
        db.query(`SELECT full_name FROM barangay_officialstable WHERE is_captain = 1 LIMIT 1`, (capErr, capRes) => {
            if (!capErr && capRes.length > 0) {
                docData.captain_name = capRes[0].full_name;
            } else {
                docData.captain_name = null;
            }
            res.json(docData);
        });
    });
});

// PUT: Reject a document and log the reason
router.put('/reject/:id', async (req, res) => {
    const requestId = req.params.id;
    const { reason } = req.body;
    const official_id = req.user.id;

    if (typeof reason !== 'string' || !reason.trim() || reason.length > 255) {
        return res.status(400).json({ error: 'Enter a rejection reason of up to 255 characters.' });
    }

    const outcome = await serializedTransaction('staff', async connection => {
        const [[info]] = await connection.query(`
            SELECT res.first_name, res.last_name, res.email_address, doc.doc_name, off.full_name as staff_name, req.requirement_file, req.authorization_proof, off.can_review
            FROM Document_RequestTable req
            JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
            JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
            LEFT JOIN Barangay_OfficialsTable off ON off.official_id = ?
            WHERE req.request_id = ? FOR UPDATE
        `, [official_id, requestId]);

        if (!info) return { status: 404, error: 'Request not found.' };
        if (req.user.role !== 'Admin' && !info.can_review) return { status: 403, error: 'Review permission is required.' };

        const [result] = await connection.query(
            `UPDATE Document_RequestTable r
            LEFT JOIN Queue_ManagementTable q ON q.request_id = r.request_id
            SET r.status = 'Rejected', q.service_status = 'Rejected', remarks = ? WHERE r.request_id = ? AND status = 'Pending'`,
            [reason, requestId]
        );
        if (!result.affectedRows) return { status: 409, error: 'This request is no longer pending.' };

        const residentName = `${info.first_name} ${info.last_name}`;
        const docName = info.doc_name || 'Document';
        const staffName = info.staff_name || 'Staff';
        const logDetails = `Staff ${staffName} rejected ${docName} Request #${requestId} for Resident ${residentName}. Reason: ${reason}`;
        await connection.query(
            `INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)`,
            [official_id, 'Reject Document', logDetails]
        );

        return { info, residentName, docName };
    });

    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });

    const { info, residentName, docName } = outcome;
    for (const fileRef of [info.requirement_file, info.authorization_proof]) {
        if (!fileRef) continue;
        const filePath = path.join(process.cwd(), fileRef);
        fs.unlink(filePath, (unlinkErr) => {
            if (unlinkErr && unlinkErr.code !== 'ENOENT') {
                console.error(`Failed to delete file ${filePath}:`, unlinkErr);
            }
        });
    }

    if (info.email_address) {
        sendNotificationEmail(info.email_address, 'Barangay Document Rejected', `Good day ${residentName}. We regret to inform you that your request for ${docName} has been rejected. Reason: ${reason}`);
    }
    res.json({ message: 'Document successfully rejected and files cleaned.' });
});

// FEATURE 5: PUT - Mark a document as "No-Show" / Forfeited
router.put('/no-show/:id', async (req, res) => {
    const requestId = req.params.id;
    const official_id = req.user.id;

    const outcome = await serializedTransaction('staff', async connection => {
        const [[info]] = await connection.query(`
            SELECT res.first_name, res.last_name, res.email_address, doc.doc_name, off.full_name as staff_name
            FROM Document_RequestTable req
            JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
            JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
            LEFT JOIN Barangay_OfficialsTable off ON off.official_id = ?
            WHERE req.request_id = ? FOR UPDATE
        `, [official_id, requestId]);

        if (!info) return { status: 404, error: 'Request not found.' };

        const [result] = await connection.query(
            `UPDATE Document_RequestTable r
            LEFT JOIN Queue_ManagementTable q ON q.request_id = r.request_id
            SET r.status = 'Cancelled', q.service_status = 'Cancelled', remarks = 'Forfeited (No-Show)' WHERE r.request_id = ? AND status = 'Ready for Pickup' AND or_number IS NULL AND pick_up_date < DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)`,
            [requestId]
        );
        if (!result.affectedRows) return { status: 409, error: 'This request is not eligible for forfeiture.' };

        const residentName = `${info.first_name} ${info.last_name}`;
        const docName = info.doc_name || 'Document';
        const staffName = info.staff_name || 'Staff';
        const logDetails = `Staff ${staffName} marked ${docName} Request #${requestId} as No-Show for Resident ${residentName}.`;
        await connection.query(
            `INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)`,
            [official_id, 'No-Show / Forfeiture', logDetails]
        );

        return { info, residentName, docName };
    });

    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });

    if (outcome.info.email_address) {
        sendNotificationEmail(outcome.info.email_address, 'Barangay Document Forfeited', `Good day ${outcome.residentName}. You missed your appointment to claim your ${outcome.docName}. Your request has been officially forfeited.`);
    }
    res.json({ message: 'Document forfeited as No-Show.' });
});

// GET: Fetch full transaction receipt by Request ID
router.get('/receipt/:requestId', async (req, res) => {
    const pool = db.promise();
    const [[receipt]] = await pool.query(`
        SELECT r.request_id, r.status, r.or_number, r.requested_for_others, r.requested_for_name,
               res.first_name, res.last_name, doc.doc_name
        FROM Document_RequestTable r
        JOIN Resident_ProfileTable res ON res.resident_id = r.resident_id
        JOIN Document_TemplateTable doc ON doc.doc_type_id = r.doc_type_id
        WHERE r.request_id = ?`, [req.params.requestId]);
    if (!receipt) return res.status(404).json({ error: 'Receipt not found.' });

    const [[payment]] = await pool.query(`
        SELECT or_number, cashier_name AS staff_name, amount_paid, DATE_FORMAT(paid_at, '%Y-%m-%d') AS payment_date
        FROM payment_receipts WHERE request_id = ?`, [receipt.request_id]);
    if (payment) return res.json({ ...receipt, ...payment });

    // Older payments may have only a matching audit event.
    const { payment_date, amount_paid, staff_name } = await legacyPayment(pool, receipt);
    res.json({ ...receipt, payment_date, amount_paid, staff_name });
});

// GET: Fetch all completed, rejected, or cancelled document records
router.get('/document-records', (req, res) => {
    const sql = `
        SELECT req.request_id, req.status, req.pick_up_date, req.date_requested, req.purpose, req.remarks, req.or_number, req.requested_for_others, req.requested_for_name,
               res.first_name, res.last_name, 
               doc.doc_name, q.daily_sequence_no
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        LEFT JOIN Queue_ManagementTable q ON req.request_id = q.request_id
        WHERE req.status IN ('Released', 'Rejected', 'Cancelled')
        ORDER BY req.date_requested DESC
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// NEW: Fetch current staff profile & permissions
router.get('/profile/:id', (req, res) => {
    if (req.user.role === 'Staff' && String(req.user.id) !== req.params.id) return res.sendStatus(403);
    const sql = `SELECT official_id, full_name, role, can_review FROM Barangay_OfficialsTable WHERE official_id = ?`;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ error: "Staff not found" });
        res.json(results[0]);
    });
});

// Keep counts even when the recent task list is empty.
router.get('/dashboard-stats', async (req, res) => {
    const [rows] = await db.promise().query(`
        SELECT totals.*, recent.* FROM (
            SELECT COUNT(CASE WHEN status='Pending' THEN 1 END) AS pending,
                   COUNT(CASE WHEN status IN ('Waiting for Printing','Ready to Print') THEN 1 END) AS ready,
                   COUNT(CASE WHEN status='Ready for Pickup' THEN 1 END) AS pickup,
                   COUNT(CASE WHEN status='Released' THEN 1 END) AS released
            FROM document_requesttable
        ) totals LEFT JOIN (
            SELECT r.request_id,r.status,r.date_requested,p.first_name,p.last_name,d.doc_name
            FROM document_requesttable r JOIN resident_profiletable p USING(resident_id)
            JOIN document_templatetable d USING(doc_type_id)
            WHERE r.status IN ('Pending','Waiting for Printing','Ready to Print','Ready for Pickup')
            ORDER BY r.date_requested DESC,r.request_id DESC LIMIT 5
        ) recent ON 1=1 ORDER BY recent.date_requested DESC,recent.request_id DESC`);
    const { pending, ready, pickup, released } = rows[0];
    const recentTasks = rows.filter(row => row.request_id != null)
        .map(({request_id,status,first_name,last_name,doc_name}) => ({request_id,status,first_name,last_name,doc_name}));
    res.json({ pending, ready, pickup, released, canReview: req.user.canReview, recentTasks });
});

export default router;