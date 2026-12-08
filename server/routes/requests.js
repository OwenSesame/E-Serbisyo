import { randomUUID } from 'node:crypto';
import { bookingDates } from '../utils/bookingDates.js';
import { serializedTransaction } from '../utils/serializedTransaction.js';
import express from 'express';
import db from '../db.js'; // Adjust path if your db connection is elsewhere
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { verifyToken, requireRole } from '../middleware/authMiddleware.js';
import { processIDPhoto } from '../utils/imageProcessor.js';

const router = express.Router();

// Setup Multer for saving the requirement files into the 'uploads' folder
const storage = multer.diskStorage({
    destination: './uploads/',
    filename: (req, file, cb) => {
        cb(null, 'req_' + randomUUID() + path.extname(file.originalname));
    }
});

// SECURE FILE UPLOAD CONFIGURATION (Feature 2)
const fileFilter = (req, file, cb) => {
    const allowedTypes = /^\.(jpe?g|png|pdf)$/; // Also allow PDF for document requirements
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype);

    if (mimetype && extname) {
        return cb(null, true);
    } else {
        cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "Security Error: Only .png, .jpg, .jpeg, and .pdf files are allowed!"));
    }
};

const upload = multer({ 
    storage, 
    fileFilter,
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB Limit
});

router.get('/available-dates', async (req, res) => {
    const dates = bookingDates();
    const range = [dates[0].date, dates.at(-1).date];
    const pool = db.promise();
    const [[defaults], [overrides], [counts]] = await Promise.all([
        pool.query("SELECT setting_value FROM system_settingstable WHERE setting_key = 'DEFAULT_DAILY_LIMIT'"),
        pool.query("SELECT CAST(specific_date AS CHAR) AS day, document_limit FROM Date_Specific_LimitsTable WHERE specific_date BETWEEN ? AND ?", range),
        pool.query("SELECT CAST(pick_up_date AS CHAR) AS day, COUNT(*) AS booked FROM Document_RequestTable WHERE pick_up_date BETWEEN ? AND ? AND status NOT IN ('Cancelled','Rejected') GROUP BY pick_up_date", range)
    ]);
    const limits = new Map(overrides.map(row => [row.day, row.document_limit]));
    const booked = new Map(counts.map(row => [row.day, row.booked]));
    res.json(dates.map(day => {
        const limit = Number(limits.get(day.date) ?? defaults[0]?.setting_value ?? 50);
        return { ...day, isFull: limit >= 0 && (booked.get(day.date) ?? 0) >= limit };
    }));
});

function rejectBooking(message, status = 400) {
    throw Object.assign(new Error(message), { status });
}

router.post('/submit', verifyToken, requireRole(['Resident']), upload.fields([
    { name: 'requirement_file', maxCount: 1 }, { name: 'authorization_proof', maxCount: 1 }
]), async (req, res, next) => {
    const { doc_type_id, purpose, scheduled_date, requested_for_others, requested_for_name } = req.body;
    const resident = req.user.id;
    const forOthers = [true, 'true', 1, '1'].includes(requested_for_others);
    const name = forOthers && typeof requested_for_name === 'string' ? requested_for_name.trim() : null;
    const files = new Set(Object.values(req.files || {}).flat().map(file => file.path));
    let requirement = req.files?.requirement_file?.[0].path;
    let proof = req.files?.authorization_proof?.[0].path;

    try {
        if (forOthers && !name) rejectBooking('Please enter the full name of the person this document is for.');
        if (name?.length > 100) rejectBooking('Enter a name of up to 100 characters.');
        if (forOthers && !proof) rejectBooking('Please upload proof of authorization or relationship.');
        if (!forOthers && proof) rejectBooking('Authorization proof is only needed when applying for someone else.');
        if (!Number.isSafeInteger(Number(doc_type_id)) || Number(doc_type_id) < 1 || typeof purpose !== 'string' || !purpose.trim() || purpose.length > 255)
            rejectBooking('Select a document and enter a purpose of up to 255 characters.');
        if (!bookingDates().some(day => day.date === scheduled_date)) rejectBooking('Choose an available appointment within the next 14 days.');
        if (requirement) { requirement = await processIDPhoto(requirement); files.add(requirement); }
        if (proof) { proof = await processIDPhoto(proof); files.add(proof); }

        const queueNumber = await serializedTransaction('booking', async connection => {
            const [details] = await connection.query(`
                SELECT res.first_name, res.last_name, doc.doc_name, doc.requires_attachment
                FROM Resident_ProfileTable res JOIN Document_TemplateTable doc ON doc.doc_type_id = ?
                WHERE res.resident_id = ? AND doc.available = 1 FOR UPDATE`, [doc_type_id, resident]);
            if (!details.length) rejectBooking('This document is unavailable.');
            if (details[0].requires_attachment && !requirement) rejectBooking('Please upload the required document/ID.');
            const [duplicates] = await connection.query(`
                SELECT request_id FROM Document_RequestTable WHERE resident_id = ? AND doc_type_id = ?
                AND status IN ('Pending','Waiting for Printing','Ready to Print','Ready for Pickup')
                AND COALESCE(requested_for_others,0) = ? AND (? = 0 OR requested_for_name = ?) LIMIT 1`,
                [resident, doc_type_id, Number(forOthers), Number(forOthers), name]);
            if (duplicates.length) rejectBooking('Anti-Spam Alert: You already have an active request for this document type in the queue!', 403);
            const [[capacity]] = await connection.query(`SELECT COALESCE(
                (SELECT document_limit FROM Date_Specific_LimitsTable WHERE specific_date = ?),
                (SELECT setting_value FROM system_settingstable WHERE setting_key = 'DEFAULT_DAILY_LIMIT'), 50) AS dayLimit,
                (SELECT COUNT(*) FROM Document_RequestTable WHERE pick_up_date = ? AND status NOT IN ('Cancelled','Rejected')) AS booked`,
                [scheduled_date, scheduled_date]);
            if (Number(capacity.dayLimit) >= 0 && Number(capacity.booked) >= Number(capacity.dayLimit))
                rejectBooking('This date is already full. Please select another date.', 403);
            const [[sequence]] = await connection.query(`SELECT COALESCE(MAX(q.daily_sequence_no),0) + 1 AS nextNumber
                FROM Queue_ManagementTable q JOIN Document_RequestTable r ON q.request_id = r.request_id WHERE r.pick_up_date = ?`, [scheduled_date]);
            const [result] = await connection.query(`INSERT INTO Document_RequestTable
                (resident_id, doc_type_id, purpose, requirement_file, status, pick_up_date, requested_for_others, requested_for_name, authorization_proof)
                VALUES (?, ?, ?, ?, 'Pending', ?, ?, ?, ?)`, [resident, doc_type_id, purpose.trim(), requirement ?? null, scheduled_date, Number(forOthers), name, proof ?? null]);
            await connection.query('INSERT INTO Queue_ManagementTable (request_id, daily_sequence_no) VALUES (?, ?)', [result.insertId, sequence.nextNumber]);
            const applicant = details[0].first_name + ' ' + details[0].last_name;
            await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
                [resident, 'Document Requested', `${applicant} requested ${details[0].doc_name} for ${name || applicant} on ${scheduled_date} (Request #${result.insertId})`]);
            return Number(sequence.nextNumber);
        });
        res.json({ message: 'Application submitted successfully', queue_number: queueNumber });
    } catch (err) {
        await Promise.all([...files].map(file => fs.promises.rm(file, { force: true }).catch(error => console.error('Upload cleanup failed:', error.code))));
        if (err.status) return res.status(err.status).json({ error: err.message });
        next(err);
    }
});

// GET: Fetch the latest request for the dashboard
router.get('/latest/:residentId', verifyToken, requireRole(['Resident']), (req, res) => {
    const sql = `
        SELECT r.request_id, r.status as request_status, r.or_number, r.requested_for_others, r.requested_for_name, q.daily_sequence_no, r.pick_up_date as scheduled_date, doc.doc_name, doc.base_fee
        FROM Document_RequestTable r
        JOIN Document_TemplateTable doc ON r.doc_type_id = doc.doc_type_id
        JOIN Queue_ManagementTable q ON r.request_id = q.request_id
        WHERE r.resident_id = ? 
        ORDER BY r.date_requested DESC LIMIT 1
    `;
    db.query(sql, [req.user.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results[0] || {});
    });
});

// GET: Fetch the complete history of requests for a resident
router.get('/history/:residentId', verifyToken, requireRole(['Resident']), (req, res) => {
    const sql = `
        SELECT r.request_id, doc.doc_name, doc.base_fee, r.date_requested, r.pick_up_date, r.status, r.remarks, r.or_number, r.requested_for_others, r.requested_for_name, q.daily_sequence_no 
        FROM Document_RequestTable r
        JOIN Document_TemplateTable doc ON r.doc_type_id = doc.doc_type_id
        LEFT JOIN Queue_ManagementTable q ON r.request_id = q.request_id
        WHERE r.resident_id = ? 
        ORDER BY r.date_requested DESC
    `;
    db.query(sql, [req.user.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// PUT: Cancel a pending request
router.put('/cancel/:id', verifyToken, requireRole(['Resident']), (req, res) => {
    // 1. Fetch the requirement_file and authorization_proof first
    db.query(`SELECT requirement_file, authorization_proof FROM Document_RequestTable WHERE request_id = ? AND resident_id = ?`, [req.params.id, req.user.id], (fetchErr, fetchRes) => {
        if (fetchErr) return res.status(500).json({ error: "Database error" });
        const requirementFile = fetchRes.length > 0 ? fetchRes[0].requirement_file : null;
        const authorizationProof = fetchRes.length > 0 ? fetchRes[0].authorization_proof : null;

        // We use TRIM() just in case there are invisible spaces saving in your database
        const sql = `UPDATE Document_RequestTable SET status = 'Cancelled' WHERE request_id = ? AND resident_id = ? AND TRIM(status) = 'Pending'`;
        
        db.query(sql, [req.params.id, req.user.id], (err, result) => {
            if (err) return res.status(500).json({ error: "Database error" });
            
            // Check if the database actually changed a row!
            if (result.affectedRows === 0) {
                return res.status(400).json({ error: "Could not cancel. It may have already been processed by staff." });
            }

            // 3. Garbage Collection: Delete physical files from the server
            if (requirementFile) {
                const filePath = path.join(process.cwd(), requirementFile);
                fs.unlink(filePath, (unlinkErr) => {
                    if (unlinkErr && unlinkErr.code !== 'ENOENT') {
                        console.error(`Failed to delete requirement file ${filePath}:`, unlinkErr);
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

            res.json({ message: "Request cancelled successfully" });
        });
    });
});
// GET: Fetch all available document types for the dropdown
router.get('/documents', (req, res) => {
    const sql = `SELECT doc_type_id, doc_name, base_fee, available, requires_attachment FROM Document_TemplateTable WHERE available = 1`;
    
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});
export default router;