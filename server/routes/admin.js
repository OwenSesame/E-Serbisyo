import { validPassword, passwordHint } from '../utils/passwordPolicy.js';
import express from 'express';
import db from '../db.js';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import fs from 'fs';
import path from 'path';
import transporter from '../utils/mailer.js';
import { serializedTransaction } from '../utils/serializedTransaction.js';
import { verifyToken, requireRole } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply JWT verification and Admin-only RBAC to all routes in this file
router.use(verifyToken);
router.use(requireRole(['Admin']));

async function auditWrite(connection, adminId, action, details) {
    await connection.query(
        'INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
        [adminId, action, details]
    );
}

// One statement gives metrics, badges and charts the same database snapshot.
router.get('/dashboard-stats', async (req, res) => {
    const [rows] = await db.promise().query(`
        SELECT 'metrics' AS kind, NULL AS name, NULL AS value,
            (SELECT COUNT(*) FROM resident_profiletable WHERE account_status='Active') AS totalResidents,
            (SELECT COUNT(*) FROM resident_profiletable WHERE account_status='Pending') AS residentApprovals,
            COUNT(CASE WHEN status NOT IN ('Released','Cancelled','Rejected') THEN 1 END) AS activeQueue,
            COUNT(CASE WHEN status='Pending' THEN 1 END) AS awaitingApproval,
            COUNT(CASE WHEN status IN ('Ready to Print','Waiting for Printing','Ready for Pickup') THEN 1 END) AS ready
        FROM document_requesttable
        UNION ALL
        (SELECT 'reason', purpose, COUNT(*), NULL, NULL, NULL, NULL, NULL
         FROM document_requesttable WHERE TRIM(purpose) <> ''
         GROUP BY purpose ORDER BY COUNT(*) DESC, purpose LIMIT 4)
        UNION ALL
        (SELECT 'doc', d.doc_name, COUNT(*), NULL, NULL, NULL, NULL, NULL
         FROM document_requesttable r JOIN document_templatetable d USING(doc_type_id)
         GROUP BY d.doc_name ORDER BY COUNT(*) DESC, d.doc_name LIMIT 4)
        ORDER BY value DESC, name`);
    const { totalResidents, residentApprovals, activeQueue, awaitingApproval, ready } = rows.find(row => row.kind === 'metrics');
    const chart = kind => rows.filter(row => row.kind === kind).map(({name,value}) => ({name,value}));
    res.json({ totalResidents, activeQueue, awaitingApproval, topReasons: chart('reason'),
        frequentDocs: chart('doc'), badgeCounts: { pending: awaitingApproval, ready, residentApprovals } });
});

// GET: Fetch ALL users with every detail needed for tables and editing
router.get('/accounts', (req, res) => {
    const sql = `
        SELECT 
            official_id as id, 
            full_name as name, 
            username, 
            '' as first_name, 
            '' as last_name, 
            '' as contact_number, 
            '' as email_address, 
            role, 
            'official' as account_type,
            account_status,
            is_captain
        FROM barangay_officialstable
        WHERE account_status != 'Archived'
        UNION
        SELECT 
            resident_id as id, 
            CONCAT(first_name, ' ', last_name) as name, 
            '' as username, 
            first_name, 
            last_name, 
            contact_number, 
            email_address, 
            'Resident' as role, 
            'resident' as account_type,
            account_status,
            0 as is_captain
        FROM resident_profiletable
        WHERE account_status NOT IN ('Archived', 'Pending', 'Rejected')
        ORDER BY role ASC, name ASC
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// PUT: Update Account Details and Record in Audit Log
router.put('/accounts/update', async (req, res) => {
    const { id, account_type, full_name, username, first_name, last_name, contact_number, email_address } = req.body;
    const adminId = req.user.id;
    const targetName = account_type === 'official' ? full_name : `${first_name} ${last_name}`;

    if (account_type === 'official' && username !== undefined && (typeof username !== 'string' || !username.trim())) {
        return res.status(400).json({ error: 'Enter a username.' });
    }

    const sql = account_type === 'official'
        ? 'UPDATE barangay_officialstable SET full_name = ?, username = COALESCE(?,username) WHERE official_id = ?'
        : 'UPDATE resident_profiletable SET first_name = ?, last_name = ?, contact_number = ?, email_address = ? WHERE resident_id = ?';
    const params = account_type === 'official'
        ? [full_name, username?.trim() ?? null, id]
        : [first_name, last_name, contact_number, email_address, id];

    try {
        await serializedTransaction('admin', async connection => {
            await connection.query(sql, params);
            await auditWrite(connection, adminId, 'Account Update', `Updated ${account_type} profile for: ${targetName}`);
        });
        res.json({ message: 'Account updated successfully!' });
    } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This username or email is already in use.' });
        return res.status(500).json({ error: 'Database error' });
    }
});

// ARCHIVE: Soft Delete an Account (preserves transaction & audit history)
router.put('/accounts/archive', async (req, res) => {
    const { id, account_type } = req.body || {};
    const adminId = req.user.id;

    if (!['official', 'resident'].includes(account_type)) {
        return res.status(400).json({ error: 'Invalid account type.' });
    }
    if (account_type === 'official' && Number(id) === Number(adminId)) {
        return res.status(400).json({ error: 'You cannot archive your own account.' });
    }

    const sql = account_type === 'official'
        ? "UPDATE barangay_officialstable SET account_status = 'Archived', is_captain = 0 WHERE official_id = ? AND account_status != 'Archived'"
        : "UPDATE resident_profiletable SET account_status = 'Archived' WHERE resident_id = ? AND account_status != 'Archived'";

    const result = await serializedTransaction('admin', async connection => {
        const [update] = await connection.query(sql, [id]);
        if (!update.affectedRows) return { status: 404, error: 'Account not found or already archived.' };
        await connection.query('DELETE FROM auth_sessions WHERE account_id=? AND account_role IN (?)',
            [id, account_type === 'official' ? ['Admin','Staff'] : ['Resident']]);
        await auditWrite(connection, adminId, 'Account Archive', `Archived ${account_type} account (ID: ${id}).`);
        return { ok: true };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ message: `${account_type === 'official' ? 'Staff' : 'Resident'} account archived successfully.` });
});
// --- ADMIN DOCUMENT TEMPLATE MANAGEMENT ---

// GET all documents (including hidden ones)
router.get('/document-templates', (req, res) => {
    db.query("SELECT * FROM Document_TemplateTable", (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// POST a new document type
router.post('/document-templates', async (req, res) => {
    const { doc_name, base_fee, requires_attachment } = req.body;
    await serializedTransaction('admin', async connection => {
        const [result] = await connection.query(
            'INSERT INTO Document_TemplateTable (doc_name, base_fee, available, requires_attachment) VALUES (?, ?, 1, ?)',
            [doc_name, base_fee, requires_attachment || 0]
        );
        await auditWrite(connection, req.user.id, 'Document Template', `Created document template #${result.insertId}: ${doc_name} (₱${base_fee})`);
    });
    res.json({ message: 'New Document Template Created!' });
});

// PUT (Toggle availability on or off)
router.put('/document-templates/:id/toggle', async (req, res) => {
    const { available } = req.body;
    await serializedTransaction('admin', async connection => {
        await connection.query('UPDATE Document_TemplateTable SET available = ? WHERE doc_type_id = ?', [available, req.params.id]);
        await auditWrite(connection, req.user.id, 'Document Template', `Set document template #${req.params.id} availability to ${available ? 'Available' : 'Hidden'}`);
    });
    res.json({ message: 'Document status updated!' });
});

// PUT (Toggle attachment requirement on or off)
router.put('/document-templates/:id/toggle-attachment', async (req, res) => {
    const { requires_attachment } = req.body;
    await serializedTransaction('admin', async connection => {
        await connection.query('UPDATE Document_TemplateTable SET requires_attachment = ? WHERE doc_type_id = ?', [requires_attachment, req.params.id]);
        await auditWrite(connection, req.user.id, 'Document Template', `Set document template #${req.params.id} attachment requirement to ${requires_attachment ? 'Required' : 'Optional'}`);
    });
    res.json({ message: 'Attachment requirement updated!' });
});

// GET: Fetch Staff List for Toggle Feature
router.get('/staff-list', (req, res) => {
    // We select official_id as user_id so React understands it
    const sql = "SELECT official_id as user_id, full_name, username, role, can_review FROM barangay_officialstable WHERE role = 'Staff' AND account_status != 'Archived'";
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// POST: Create New Staff (with hashed password)
router.post('/create-staff', async (req, res) => {
    const { full_name, username, password, email_address } = req.body || {};
    if (!validPassword(password)) return res.status(400).json({error:passwordHint});
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        await serializedTransaction('admin', async connection => {
            const [result] = await connection.query(
                "INSERT INTO barangay_officialstable (full_name, username, password_hash, role, can_review, account_status, email_address) VALUES (?, ?, ?, 'Staff', 1, 'Active', ?)",
                [full_name, username, hashedPassword, email_address || null]
            );
            await auditWrite(connection, req.user.id, 'Account Creation', `Created staff account #${result.insertId}: ${full_name} (${username})`);
        });
        res.json({ message: 'Staff account created!' });
    } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Database error or username taken.' });
        res.status(500).json({ error: 'Database error or username taken.' });
    }
});

// PUT: Toggle Staff Access and Record in Audit Log
router.put('/staff/:id/toggle-access', async (req, res) => {
    const { can_review } = req.body;
    const staffId = req.params.id;
    const adminId = req.user.id;
    const accessStatus = can_review === 1 ? 'GRANTED' : 'REVOKED';

    await serializedTransaction('admin', async connection => {
        await connection.query('UPDATE barangay_officialstable SET can_review = ? WHERE official_id = ?', [can_review, staffId]);
        await auditWrite(connection, adminId, 'Privilege Change', `Pending Review access ${accessStatus} for Staff ID: ${staffId}`);
    });
    res.json({ message: `Access ${accessStatus} successfully.` });
});

// PUT: Toggle Staff Account Status (Active/Suspended)
router.put('/staff/:id/toggle-status', async (req, res) => {
    const { status } = req.body;
    const staffId = req.params.id;
    const adminId = req.user.id;

    if (!['Active','Suspended'].includes(status)) return res.sendStatus(400);
    const changed = await serializedTransaction('admin', async connection => {
        const [result] = await connection.query("UPDATE barangay_officialstable SET account_status=? WHERE official_id=? AND role='Staff' AND account_status IN ('Active','Suspended')",[status,staffId]);
        if (!result.affectedRows) return false;
        if (status === 'Suspended') await connection.query("DELETE FROM auth_sessions WHERE account_role='Staff' AND account_id=?",[staffId]);
        await auditWrite(connection, adminId, 'Account Management', `Changed account status to ${status} for Staff ID: ${staffId}`);
        return true;
    });
    if (!changed) return res.sendStatus(404);
    res.json({ message: `Account status updated to ${status}.` });
});

// PUT: Set Staff as Captain
router.put('/staff/:id/toggle-captain', async (req, res) => {
    const staffId = req.params.id;
    const adminId = req.user.id;

    const result = await serializedTransaction('admin', async connection => {
        const [[target]] = await connection.query(
            "SELECT official_id FROM barangay_officialstable WHERE official_id = ? AND account_status = 'Active' FOR UPDATE",
            [staffId]
        );
        if (!target) return { status: 404, error: 'Active official not found.' };
        await connection.query('UPDATE barangay_officialstable SET is_captain = 0');
        await connection.query('UPDATE barangay_officialstable SET is_captain = 1 WHERE official_id = ?', [staffId]);
        await auditWrite(connection, adminId, 'Captain Change', `Assigned Staff ID: ${staffId} as the new Barangay Captain.`);
        return { ok: true };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ message: 'Staff successfully assigned as Barangay Captain.' });
});

// GET: Fetch System Audit Logs
router.get('/audit-logs', (req, res) => {
    // Resident and official IDs overlap. Legacy requests recorded ID 0 and ended in "(Request #N)".
    const sql = `
        SELECT a.log_id, a.action_type, a.details, a.timestamp,
            CASE
                WHEN a.action_type IN ('Document Requested','Resident Upload Rejected','Resident Preview Denied') THEN
                    CASE WHEN r.resident_id IS NULL THEN 'Unverified'
                         ELSE COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(r.first_name), ''),
                              NULLIF(TRIM(r.middle_name), ''), NULLIF(TRIM(r.last_name), ''))), ''),
                              CONCAT('Resident #', r.resident_id)) END
                WHEN a.user_id = 0 THEN 'System'
                ELSE COALESCE(NULLIF(TRIM(p.cashier_name), ''), NULLIF(TRIM(b.full_name), ''),
                              NULLIF(TRIM(b.username), ''), 'Unverified')
            END AS user_name,
            CASE
                WHEN a.action_type IN ('Document Requested','Resident Upload Rejected','Resident Preview Denied') THEN 'Resident'
                WHEN a.user_id = 0 THEN 'System'
                ELSE b.role
            END AS user_role
        FROM audits_logstable a
        LEFT JOIN document_requesttable legacy ON a.action_type = 'Document Requested' AND a.user_id = 0
            AND a.details REGEXP '[(]Request #[0-9]+[)]$'
            AND legacy.request_id = CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(a.details, '#', -1), ')', 1) AS UNSIGNED)
        LEFT JOIN resident_profiletable r ON a.action_type IN ('Document Requested','Resident Upload Rejected','Resident Preview Denied')
            AND r.resident_id = COALESCE(NULLIF(a.user_id, 0), legacy.resident_id)
        LEFT JOIN barangay_officialstable b ON a.action_type NOT IN ('Document Requested','Resident Upload Rejected','Resident Preview Denied') AND a.user_id = b.official_id
        LEFT JOIN payment_receipts p ON p.audit_id = a.log_id
        ORDER BY a.timestamp DESC, a.log_id DESC
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// --- NEW: RESIDENT APPROVAL WORKFLOW ---

// GET: Fetch all pending resident registrations
router.get('/pending-residents', (req, res) => {
    const sql = `
        SELECT resident_id, first_name, last_name, middle_name, date_of_birth, contact_number, email_address, addres_street, id_proof_image, account_status
        FROM resident_profiletable 
        WHERE account_status = 'Pending'
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        for (const row of results) {
            if (row.id_proof_image) row.id_proof_image = {url:'/api/review-files/registration/' + row.resident_id + '/id'};
        }
        res.json(results);
    });
});

// PUT: Approve a resident
router.put('/approve-resident/:id', async (req, res) => {
    const residentId = req.params.id;
    const adminId = req.user.id;

    const result = await serializedTransaction('admin', async connection => {
        const [[user]] = await connection.query(
            "SELECT email_address, first_name FROM resident_profiletable WHERE resident_id = ? AND account_status = 'Pending' FOR UPDATE",
            [residentId]
        );
        if (!user) return { status: 409, error: 'This registration is no longer pending.' };
        await connection.query("UPDATE resident_profiletable SET account_status = 'Active' WHERE resident_id = ?", [residentId]);
        await auditWrite(connection, adminId, 'Account Approval', `Approved resident registration for ID: ${residentId}`);
        return { user };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'no-reply@barangayfortune.gov.ph',
        to: result.user.email_address,
        subject: 'Barangay Fortune Portal - Account Approved!',
        text: `Hello ${result.user.first_name},\n\nGood news! Your registration at the Barangay Fortune E-Services Portal has been approved by the administration. You may now log in to request documents.\n\nThank you!`
    };
    transporter.sendMail(mailOptions).catch(err => console.log('Email failed to send (ignore if using dummy credentials):', err));

    res.json({ message: 'Resident approved successfully.' });
});

// PUT: Reject a resident
router.put('/reject-resident/:id', async (req, res) => {
    const residentId = req.params.id;
    const { reason } = req.body;
    const adminId = req.user.id;

    const result = await serializedTransaction('admin', async connection => {
        const [[user]] = await connection.query(
            'SELECT email_address, first_name, id_proof_image, account_status FROM resident_profiletable WHERE resident_id = ? FOR UPDATE',
            [residentId]
        );
        if (!user) return { status: 500, error: 'Resident not found' };
        if (user.account_status !== 'Pending') return { status: 409, error: 'This registration is no longer pending.' };
        await connection.query("UPDATE resident_profiletable SET account_status = 'Rejected' WHERE resident_id = ?", [residentId]);
        await auditWrite(connection, adminId, 'Account Rejection', `Rejected resident registration for ID: ${residentId}. Reason: ${reason}`);
        return { user };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });

    if (result.user.id_proof_image) {
        const filePath = path.join(process.cwd(), result.user.id_proof_image);
        fs.unlink(filePath, (unlinkErr) => {
            if (unlinkErr && unlinkErr.code !== 'ENOENT') {
                console.error(`Failed to delete file ${filePath}:`, unlinkErr);
            }
        });
    }

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'no-reply@barangayfortune.gov.ph',
        to: result.user.email_address,
        subject: 'Barangay Fortune Portal - Registration Issue',
        text: `Hello ${result.user.first_name},\n\nWe reviewed your registration at the Barangay Fortune E-Services Portal and unfortunately it was rejected.\nReason: ${reason || 'Incomplete or invalid information.'}\n\nPlease visit the Barangay Hall for further assistance.\n\nThank you.`
    };
    transporter.sendMail(mailOptions).catch(err => console.log('Email failed to send (ignore if using dummy credentials):', err));

    res.json({ message: 'Resident rejected successfully.' });
});

// FEATURE 7: Live Dashboard Analytics
router.get('/analytics', (req, res) => {
    const analytics = {};
    
    // Top 5 Most Requested Documents
    const topReasonsSql = `
        SELECT doc.doc_name as name, COUNT(req.request_id) as value
        FROM Document_RequestTable req
        JOIN Document_TemplateTable doc ON req.doc_type_id = doc.doc_type_id
        GROUP BY doc.doc_type_id
        ORDER BY value DESC
        LIMIT 5
    `;
    
    db.query(topReasonsSql, (err1, res1) => {
        if (err1) return res.status(500).json({ error: "Database error" });
        analytics.topReasons = res1;
        
        // Transaction Volume by Status
        const volumeSql = `
            SELECT status as name, COUNT(request_id) as value
            FROM Document_RequestTable
            GROUP BY status
        `;
        
        db.query(volumeSql, (err2, res2) => {
            if (err2) return res.status(500).json({ error: "Database error" });
            analytics.volume = res2;
            
            res.json(analytics);
        });
    });
});

export default router;