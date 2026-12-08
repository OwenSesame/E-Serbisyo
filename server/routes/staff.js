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
        res.json(results);
    });
}); 

// 2. Fetch full resident details to generate the printable certificate
router.get('/print-details/:id', (req, res) => {
    const sql = `
        SELECT req.request_id, req.date_requested, req.requested_for_others, req.requested_for_name,
               res.first_name, res.middle_name, res.last_name, res.addres_street, res.civil_status, res.id_proof_image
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
        const [existing] = await connection.query('SELECT request_id FROM Document_RequestTable WHERE or_number = ?', [receipt]);
        if (existing.length) return { status: 409, error: 'This receipt number is already in use.' };
        await connection.query('UPDATE Document_RequestTable SET or_number = ? WHERE request_id = ?', [receipt, id]);
        await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
            [official, 'Payment & OR Generated', `Received ₱${row.base_fee} for ${row.doc_name}, request #${id}, OR #${receipt}`]);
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
    const pool = db.promise();
    const id = req.params.id;
    const [[row]] = await pool.query(`SELECT req.status, req.or_number, res.email_address, doc.doc_name, off.can_review
        FROM Document_RequestTable req JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        JOIN Barangay_OfficialsTable off ON off.official_id = ? WHERE req.request_id = ?`, [req.user.id, id]);
    if (!row) return res.status(404).json({ error: 'Request not found.' });
    if (status === 'Waiting for Printing' && req.user.role !== 'Admin' && !row.can_review)
        return res.status(403).json({ error: 'Review permission is required.' });
    if (!previous.includes(row.status)) return res.status(409).json({ error: 'The request is no longer at this step.' });
    if (status === 'Released' && (!row.or_number || typeof orNumber !== 'string' || row.or_number.toUpperCase() !== orNumber.trim().toUpperCase()))
        return res.status(400).json({ error: 'Enter the official receipt issued for this request.' });
    if (status === 'Released') {
        const [conflicts] = await pool.query('SELECT request_id FROM Document_RequestTable WHERE or_number = ? AND request_id <> ? LIMIT 1', [row.or_number, id]);
        if (conflicts.length) return res.status(409).json({ error: 'This receipt is linked to multiple requests. Ask the cashier to reconcile it before release.' });
    }
    const [update] = await pool.query(`UPDATE Document_RequestTable r
        LEFT JOIN Queue_ManagementTable q ON q.request_id = r.request_id
        SET r.status = ?, r.processed_by = ?, q.service_status = IF(? = 'Released', 'Completed', q.service_status)
        WHERE r.request_id = ? AND r.status = ?`, [status, req.user.id, status, id, row.status]);
    if (!update.affectedRows) return res.status(409).json({ error: 'The request changed. Refresh the queue.' });
    db.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
        [req.user.id, 'Process Document', `Request #${id} (${row.doc_name}): ${status}`],
        err => { if (err) console.error('Could not log request status:', err.code); });
    if (row.email_address) sendNotificationEmail(row.email_address, 'Barangay document update', `Your request for ${row.doc_name} is now marked ${status}.`);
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
router.put('/reject/:id', (req, res) => {
    const requestId = req.params.id;
    const { reason } = req.body;
    const official_id = req.user.id;

    // 1. Fetch names, requirement_file, and authorization_proof for the log and cleanup
    const nameSql = `
        SELECT res.first_name, res.last_name, res.email_address, doc.doc_name, off.full_name as staff_name, req.requirement_file, req.authorization_proof, off.can_review
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        LEFT JOIN Barangay_OfficialsTable off ON off.official_id = ?
        WHERE req.request_id = ?
    `;
    db.query(nameSql, [official_id, requestId], (nameErr, nameRes) => {
        if (nameErr) return res.status(500).json({ error: "Database error" });
        const residentName = nameRes.length > 0 ? `${nameRes[0].first_name} ${nameRes[0].last_name}` : 'Unknown Resident';
        const docName = nameRes.length > 0 ? nameRes[0].doc_name : 'Document';
        const staffName = nameRes.length > 0 && nameRes[0].staff_name ? nameRes[0].staff_name : 'Staff';
        if (!nameRes.length) return res.status(404).json({ error: 'Request not found.' });
        if (req.user.role !== 'Admin' && !nameRes[0].can_review) return res.status(403).json({ error: 'Review permission is required.' });
        if (typeof reason !== 'string' || !reason.trim() || reason.length > 255) return res.status(400).json({ error: 'Enter a rejection reason of up to 255 characters.' });
        const requirementFile = nameRes.length > 0 ? nameRes[0].requirement_file : null;
        const authorizationProof = nameRes.length > 0 ? nameRes[0].authorization_proof : null;

        // 2. Change the status to Rejected
        const sql = `UPDATE Document_RequestTable SET status = 'Rejected', remarks = ? WHERE request_id = ? AND status = 'Pending'`;
        
        db.query(sql, [reason, requestId], (err, result) => {
            if (err) return res.status(500).json({ error: "Database error" });

            if (!result.affectedRows) return res.status(409).json({ error: 'This request is no longer pending.' });
            // 3. Garbage Collection: Delete physical files from the server
            if (requirementFile) {
                const filePath = path.join(process.cwd(), requirementFile);
                fs.unlink(filePath, (unlinkErr) => {
                    if (unlinkErr && unlinkErr.code !== 'ENOENT') {
                        console.error(`Failed to delete file ${filePath}:`, unlinkErr);
                    }
                });
            }
            if (authorizationProof) {
                const authPath = path.join(process.cwd(), authorizationProof);
                fs.unlink(authPath, (unlinkErr) => {
                    if (unlinkErr && unlinkErr.code !== 'ENOENT') {
                        console.error(`Failed to delete authorization proof ${authPath}:`, unlinkErr);
                    }
                });
            }

            // 4. Log this specific action and the reason to the Audit Logs
            const logSql = `INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)`;
            const logDetails = `Staff ${staffName} rejected ${docName} Request #${requestId} for Resident ${residentName}. Reason: ${reason}`;
            
            db.query(logSql, [official_id, 'Reject Document', logDetails], (logErr) => {
                if (logErr) console.error("Log error:", logErr);
                if (nameRes[0]?.email_address) { sendNotificationEmail(nameRes[0].email_address, 'Barangay Document Rejected', `Good day ${residentName}. We regret to inform you that your request for ${docName} has been rejected. Reason: ${reason}`); }
                res.json({ message: "Document successfully rejected and files cleaned." });
            });
        });
    });
});

// FEATURE 5: PUT - Mark a document as "No-Show" / Forfeited
router.put('/no-show/:id', (req, res) => {
    const requestId = req.params.id;
    const official_id = req.user.id;

    // 1. Fetch names for the log
    const nameSql = `
        SELECT res.first_name, res.last_name, res.email_address, doc.doc_name, off.full_name as staff_name
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        LEFT JOIN Barangay_OfficialsTable off ON off.official_id = ?
        WHERE req.request_id = ?
    `;
    db.query(nameSql, [official_id, requestId], (nameErr, nameRes) => {
        if (nameErr) return res.status(500).json({ error: "Database error" });
        const residentName = nameRes.length > 0 ? `${nameRes[0].first_name} ${nameRes[0].last_name}` : 'Unknown Resident';
        const docName = nameRes.length > 0 ? nameRes[0].doc_name : 'Document';
        const staffName = nameRes.length > 0 && nameRes[0].staff_name ? nameRes[0].staff_name : 'Staff';

        // 2. Change the status to Cancelled and add a remark
        const sql = `UPDATE Document_RequestTable SET status = 'Cancelled', remarks = 'Forfeited (No-Show)' WHERE request_id = ? AND status = 'Ready for Pickup' AND or_number IS NULL AND pick_up_date < DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)`;
        
        db.query(sql, [requestId], (err, result) => {
            if (err) return res.status(500).json({ error: "Database error" });

            if (!result.affectedRows) return res.status(409).json({ error: 'This request is not eligible for forfeiture.' });
            // 3. Log this specific action
            const logSql = `INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)`;
            const logDetails = `Staff ${staffName} marked ${docName} Request #${requestId} as No-Show for Resident ${residentName}.`;
            
            db.query(logSql, [official_id, 'No-Show / Forfeiture', logDetails], (logErr) => {
                if (logErr) console.error("Log error:", logErr);
                if (nameRes[0]?.email_address) { sendNotificationEmail(nameRes[0].email_address, 'Barangay Document Forfeited', `Good day ${residentName}. You missed your appointment to claim your ${docName}. Your request has been officially forfeited.`); }
                res.json({ message: "Document forfeited as No-Show." });
            });
        });
    });
});

// GET: Fetch full transaction receipt by Request ID
router.get('/receipt/:requestId', (req, res) => {
    const sql = `
        SELECT req.request_id, req.status, req.date_requested, req.or_number, req.requested_for_others, req.requested_for_name,
               res.first_name, res.last_name, 
               doc.doc_name, doc.base_fee,
               req.processed_by
        FROM Document_RequestTable req
        JOIN Resident_ProfileTable res ON req.resident_id = res.resident_id
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        WHERE req.request_id = ?
    `;
    db.query(sql, [req.params.requestId], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        
        if (results.length === 0) return res.status(404).json({ error: "Receipt not found." });
        
        const receipt = results[0];
        
        // Fetch the staff name
        db.query(`SELECT full_name FROM Barangay_OfficialsTable WHERE official_id = ?`, [receipt.processed_by || 0], (staffErr, staffRes) => {
            receipt.staff_name = (staffRes && staffRes.length > 0) ? staffRes[0].full_name : 'System Admin';
            res.json(receipt);
        });
    });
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
    const sql = `SELECT official_id, full_name, role, can_review FROM Barangay_OfficialsTable WHERE official_id = ?`;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ error: "Staff not found" });
        res.json(results[0]);
    });
});

// GET: Dashboard Stats for Staff
router.get('/dashboard-stats', (req, res) => {
    const stats = {};
    // Count only active requests for the staff view
    db.query(`SELECT 
        (SELECT COUNT(*) FROM Document_RequestTable WHERE status = 'Pending') as pending,
        (SELECT COUNT(*) FROM Document_RequestTable WHERE status IN ('Waiting for Printing','Ready to Print')) as ready,
        (SELECT COUNT(*) FROM Document_RequestTable WHERE status = 'Released') as released`, 
    (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results[0]);
    });
});

export default router;