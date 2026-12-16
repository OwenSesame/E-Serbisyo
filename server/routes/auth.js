import express from 'express';
import bcrypt from 'bcrypt';
import { sessionTag, verifyToken, requireRole } from '../middleware/authMiddleware.js';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import { serializedTransaction } from '../utils/serializedTransaction.js';
import { promisify } from 'node:util';
import crypto from 'crypto';
import transporter from '../utils/mailer.js';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { uploads, processIDPhoto } from '../utils/imageProcessor.js';

// RATE LIMITING CONFIGURATION (Feature 1)
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 100,
    skipSuccessfulRequests: true,
    message: { error: "Security Alert: Too many requests. Please try again later." },
    standardHeaders: true,
    legacyHeaders: false,
});

// IN-MEMORY LOGIN ATTEMPT TRACKER
const loginAttempts = new Map();
// IN-MEMORY REGISTRATION OTP TRACKER (email -> { codeHash, expiresAt })
const registrationOtps = new Map();

const router = express.Router();
const upload = uploads();
const emailLimit = limit => rateLimit({
    windowMs: 15 * 60 * 1000, limit,
    keyGenerator: req => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'invalid',
    message: { error: 'Too many requests. Please wait 15 minutes before retrying.' }
});
setInterval(() => {
    const now = Date.now();
    for (const [key, value] of registrationOtps) if (value.expiresAt <= now) registrationOtps.delete(key);
    for (const [key, value] of loginAttempts) if (value.last + 7200000 < now) loginAttempts.delete(key);
}, 60000).unref();

// SEND REGISTRATION OTP
router.post('/send-registration-otp', emailLimit(3), async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });

    try {
        const [existing] = await db.promise().query('SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ?', [email]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'This email address is already registered. Please log in or reset your password.' });
        }

        const otp = crypto.randomInt(100000, 1000000).toString();
        const codeHash = await bcrypt.hash(otp, 10);
        registrationOtps.set(email, { codeHash, attempts: 0, expiresAt: Date.now() + 10 * 60 * 1000 });

        await transporter.sendMail({
            from: process.env.EMAIL_USER || '"Barangay Fortune E-Serbisyo" <no-reply@barangayfortune.gov.ph>',
            to: email,
            subject: 'Barangay Fortune - Email Verification Code',
            html: `
                <div style="font-family: sans-serif; padding: 20px;">
                    <h2 style="color: #0f172a;">Verify Your Email Address</h2>
                    <p>Your 6-digit verification code for Barangay Fortune E-Serbisyo registration is:</p>
                    <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #2563eb; margin: 16px 0;">${otp}</div>
                    <p style="color: #64748b; font-size: 13px;">This code expires in 10 minutes.</p>
                </div>
            `
        });

        res.json({ message: 'Verification code sent to your email.' });
    } catch (err) {
        registrationOtps.delete(email);
        console.error('Failed to send registration OTP:', err.code);
        res.status(503).json({ error: 'Unable to send verification email. Please try again.' });
    }
});

// REGISTRATION ROUTE (Now with Image Upload & Email OTP)
// We add upload.single('id_proof') as a middleware
router.post('/register', upload.single('id_proof'), async (req, res) => {
    const { firstName, lastName, middleName, dateOfBirth, civilStatus, address, contactNumber, email, password, otp } = req.body || {};
    if (typeof password !== 'string' || !password) return res.status(400).json({error:'Enter a password.'});

    // Claim the current code once, even when two requests finish comparison together.
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const record = registrationOtps.get(normalizedEmail);
    const valid = record && ++record.attempts <= 5 && record.expiresAt > Date.now()
        && typeof otp === 'string' && /^\d{6}$/.test(otp.trim()) && await bcrypt.compare(otp.trim(), record.codeHash);
    if (!valid || registrationOtps.get(normalizedEmail) !== record || record.expiresAt <= Date.now()) {
        return res.status(400).json({ error: 'Invalid or expired verification code. Please request a new one.' });
    }
    registrationOtps.delete(normalizedEmail);
    const idProofImage = req.file ? await processIDPhoto(req.file) : null;

    // FEATURE/BR19: Explicit Duplicate Email Verification
    const checkEmailSql = `SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ?`;
    db.query(checkEmailSql, [normalizedEmail], async (checkErr, checkRes) => {
        if (checkErr) {
            if (idProofImage) fs.unlink(path.join(process.cwd(), idProofImage), () => {});
            return res.status(500).json({ error: "Database error during email validation." });
        }
        
        if (checkRes.length > 0) {
            if (idProofImage) fs.unlink(path.join(process.cwd(), idProofImage), () => {});
            return res.status(409).json({ error: "This email address is already registered. Please log in or reset your password." });
        }

        try {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            // Added id_proof_image and account_status to the SQL query
            const sql = `INSERT INTO Resident_ProfileTable 
            (first_name, last_name, middle_name, date_of_birth, civil_status, addres_street, contact_number, email_address, password_hash, id_proof_image, account_status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

            db.query(sql, [firstName, lastName, middleName, dateOfBirth, civilStatus, address, contactNumber, normalizedEmail, hashedPassword, idProofImage, 'Pending'], (err, result) => {
                if (err) {
                    console.error('Registration failed:', err.code);
                    if (idProofImage) fs.unlink(path.join(process.cwd(), idProofImage), () => {});
                    return res.status(500).json({ error: "Database error or email exists." });
                }
                res.status(201).json({ message: "Resident registered successfully with ID!" });
            });
        } catch (error) {
            if (idProofImage) fs.unlink(path.join(process.cwd(), idProofImage), () => {});
            res.status(500).json({ error: "Server error" });
        }
    });
});

// LOGIN ROUTE (For all 3 roles) - Protected by Rate Limiter
router.post('/login', loginLimiter, async (req, res) => {
    let { role, identifier, password } = req.body || {};
    if (typeof identifier !== 'string' || !identifier || typeof password !== 'string' || !password)
        return res.status(400).json({ error: 'Enter your login details.' });

    // --- Custom Incremental Lockout Logic ---
    identifier = identifier.trim();
    const group = role === 'Resident' ? 'resident' : 'personnel';
    const key = group + ':' + identifier.toLowerCase();
    const attemptData = loginAttempts.get(key) || { count: 0, lockUntil: 0 };
    attemptData.last = Date.now();
    loginAttempts.set(key, attemptData);

    if (attemptData.lockUntil > Date.now()) {
        const remainingTime = Math.ceil((attemptData.lockUntil - Date.now()) / 1000);
        const minutes = Math.floor(remainingTime / 60);
        const seconds = remainingTime % 60;
        return res.status(429).json({ error: `Too many failed attempts. Please try again in ${minutes}m ${seconds}s.` });
    }

    // 1. Translate UI names to Database Roles
    let dbRole = role;
    if (role === 'Barangay Staff') dbRole = 'Staff';
    if (role === 'Administrator') dbRole = 'Admin';
    if (!['Staff','Admin','Resident'].includes(dbRole)) return res.status(400).json({error:'Select a valid role.'});

    // 2. Prepare the Correct SQL based on the Role
    let sql = '';
    let queryParams = [];

    if (dbRole === 'Resident') {
        sql = `SELECT * FROM Resident_ProfileTable WHERE email_address = ?`;
        queryParams = [identifier];
    } else {
        // We check the username AND the specific role (Staff or Admin)
        sql = `SELECT * FROM Barangay_OfficialsTable WHERE username = ? AND role = ?`;
        queryParams = [identifier, dbRole];
    }

    db.query(sql, queryParams, async (err, result) => {
        if (err) {
            console.error('Login failed:', err.code);
            return res.status(500).json({ error: "Database error" });
        }
        
        const handleFailedAttempt = () => {
            attemptData.count += 1;
            let lockDuration = 0;
            
            // Lockout every 5 attempts with increasing durations
            if (attemptData.count % 5 === 0) {
                if (attemptData.count === 5) lockDuration = 1 * 60 * 1000; // 1 min
                else if (attemptData.count === 10) lockDuration = 5 * 60 * 1000; // 5 min
                else if (attemptData.count === 15) lockDuration = 15 * 60 * 1000; // 15 min
                else if (attemptData.count === 20) lockDuration = 30 * 60 * 1000; // 30 min
                else if (attemptData.count >= 25) lockDuration = 60 * 60 * 1000; // 1 hour
                
                attemptData.lockUntil = Date.now() + lockDuration;
            }
            loginAttempts.set(key, attemptData);
            
            if (lockDuration > 0) {
                const min = lockDuration / 60000;
                return res.status(429).json({ error: `Too many failed attempts. Account locked for ${min} minute(s).` });
            }
            
            return res.status(400).json({ error: "Invalid credentials" });
        };

        if (result.length === 0) return handleFailedAttempt(); // Treat non-existent user as failed attempt to prevent enumeration

        const user = result[0];

        if (!await bcrypt.compare(password, user.password_hash)) return handleFailedAttempt();
        // 3. Security Check for Suspended/Pending/Rejected Residents
        if (dbRole === 'Resident') {
            if (user.account_status === 'Suspended') {
                return res.status(403).json({ error: "Account suspended. Please visit the Barangay Hall." });
            }
            if (user.account_status === 'Pending') {
                return res.status(403).json({ error: "Account pending approval. Please wait for the admin to verify your registration." });
            }
            if (user.account_status === 'Rejected') {
                return res.status(403).json({ error: "Registration rejected. Please visit the Barangay Hall or try registering again." });
            }
        } else {
            // Staff / Admin check
            if (user.account_status === 'Suspended') {
                return res.status(403).json({ error: "Account suspended. Please contact the administrator." });
            }
        }

        if (user.account_status !== 'Active') return res.status(403).json({ error: 'Account unavailable.' });

        // 5. Generate Token and send response
        // On successful login, clear the attempts tracking for this user
        loginAttempts.delete(key);
        
        // Note: Residents use 'resident_id', Officials use 'official_id'
        const userId = dbRole === 'Resident' ? user.resident_id : user.official_id;
        const token = jwt.sign({ id: userId, role: dbRole, session: sessionTag(user.password_hash) }, process.env.JWT_SECRET, { expiresIn: '1h' });

        res.json({ 
            message: "Login successful", 
            token, 
            role: dbRole, // Send back the simple role for navigation logic
            id: userId 
        });
    });
});

const personnelPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    keyGenerator: req => req.user.role + ':' + req.user.id,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Try again in 15 minutes.' }
});

router.put('/personnel/password', verifyToken, requireRole(['Staff', 'Admin']), personnelPasswordLimiter, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string'
        || newPassword.length < 8 || Buffer.byteLength(newPassword) > 72) {
        return res.status(400).json({ error: 'Enter your current password and a new password of at least 8 characters and at most 72 bytes.' });
    }
    const query = promisify(db.query.bind(db));
    const identity = [req.user.id, req.user.role];
    const account = "official_id = ? AND role = ? AND account_status = 'Active'";
    const [user] = await query('SELECT password_hash FROM Barangay_OfficialsTable WHERE ' + account, identity);
    if (!user) return res.status(403).json({ error: 'An active personnel account is required.' });
    if (!await bcrypt.compare(currentPassword, user.password_hash)) {
        return res.status(400).json({ error: 'Incorrect current password.' });
    }
    if (await bcrypt.compare(newPassword, user.password_hash)) {
        return res.status(400).json({ error: 'Choose a different new password.' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    const result = await query(
        'UPDATE Barangay_OfficialsTable SET password_hash = ? WHERE ' + account + ' AND BINARY password_hash = ?',
        [hash, ...identity, user.password_hash]
    );
    if (!result.affectedRows) return res.status(409).json({ error: 'Your account changed. Sign in again and retry.' });
    res.sendStatus(204);
});

router.use('/profile', verifyToken, requireRole(['Resident']));
router.param('id', (req, res, next, id) => {
    if (String(req.user.id) !== id) return res.sendStatus(403);
    next();
});

// --- NEW: Get Resident Profile Data ---
router.get('/profile/:id', (req, res) => {
    const sql = `
        SELECT first_name, last_name, middle_name, email_address, contact_number, addres_street, civil_status 
        FROM Resident_ProfileTable 
        WHERE resident_id = ?
    `;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ error: "User not found" });
        res.json(results[0]);
    });
});

// --- NEW: Update Resident Contact Info ---
router.put('/profile/update/:id', (req, res) => {
    const { contact_number, addres_street } = req.body;
    const sql = `UPDATE Resident_ProfileTable SET contact_number = ?, addres_street = ? WHERE resident_id = ?`;
    
    db.query(sql, [contact_number, addres_street, req.params.id], (err, result) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json({ message: "Profile updated successfully!" });
    });
});

// --- NEW: Resident Change Password ---
router.put('/profile/change-password/:id', personnelPasswordLimiter, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !newPassword.trim()) return res.status(400).json({ error: "Enter both passwords." });
    const residentId = req.params.id;

    // 1. Fetch current hashed password
    const sql = `SELECT password_hash FROM Resident_ProfileTable WHERE resident_id = ?`;
    db.query(sql, [residentId], async (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        if (results.length === 0) return res.status(404).json({ error: "User not found" });

        const user = results[0];

        // 2. Verify current password
        const validPassword = await bcrypt.compare(currentPassword, user.password_hash);
        if (!validPassword) return res.status(400).json({ error: "Incorrect current password." });

        // 3. Hash and update new password
        try {
            const hashedPassword = await bcrypt.hash(newPassword, 10);
            const updateSql = `UPDATE Resident_ProfileTable SET password_hash = ? WHERE resident_id = ? AND BINARY password_hash = ?`;
            db.query(updateSql, [hashedPassword, residentId, user.password_hash], (updateErr, result) => {
                if (updateErr) return res.status(500).json({ error: "Failed to update password" });
                if (!result.affectedRows) return res.status(409).json({error: "Please sign in again."});
                res.json({ message: "Password updated successfully!" });
            });
        } catch (hashError) {
            res.status(500).json({ error: "Error encrypting new password." });
        }
    });
});

// --- NEW: Forgot Password (Residents and Staff) ---
router.post('/forgot-password', emailLimit(3), async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!email) return res.status(400).json({ error: 'Enter your email address.' });

    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = await bcrypt.hash(resetToken, 10);
    const expiresAt = new Date(Date.now() + 3600000);
    const origin = process.env.PUBLIC_APP_URL || 'http://127.0.0.1:5000';
    const resetLink = `${origin}/reset-password/${resetToken}?email=${encodeURIComponent(email)}`;

    let outcome;
    try {
        outcome = await serializedTransaction('reset', async connection => {
            const [residents] = await connection.query('SELECT first_name FROM Resident_ProfileTable WHERE email_address = ?', [email]);
            const [officials] = await connection.query('SELECT full_name FROM barangay_officialstable WHERE email_address = ?', [email]);
            if (residents.length + officials.length === 0) return { status: 404, error: 'No account found with this email' };
            if (residents.length + officials.length !== 1) return { status: 409, error: 'Contact the barangay office to verify the account for this email.' };

            const firstName = residents[0]?.first_name || officials[0].full_name;
            await connection.query(
                'INSERT INTO password_resettable (email, token_hash, expires_at, ip_request) VALUES (?, ?, ?, ?)',
                [email, hashedToken, expiresAt, req.ip]
            );
            await connection.query(
                'INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
                [0, 'Password Reset Requested', `User ${firstName} (${email}) requested a password reset.`]
            );

            try {
                await transporter.sendMail({
                    from: process.env.EMAIL_USER,
                    to: email,
                    subject: 'Barangay Fortune - Password Reset Request',
                    html: `
                    <div style="font-family: sans-serif; padding: 20px;">
                        <h2 style="color: #0f172a;">Password Reset Request</h2>
                        <p>Hi ${firstName},</p>
                        <p>We received a request to reset the password for your E-Serbisyo Portal account.</p>
                        <p>Click the secure link below to reset your password. This link will expire in 1 hour.</p>
                        <br>
                        <a href="${resetLink}" style="padding: 12px 24px; background-color: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Reset My Password</a>
                        <br><br>
                        <p style="color: #64748b; font-size: 13px;">If you did not request this, you can safely ignore this email. Your password will not change.</p>
                    </div>
                `
                });
            } catch (mailErr) {
                throw Object.assign(new Error('Unable to send the reset email. Please try again later.'), { status: 503, cause: mailErr });
            }
            return { ok: true };
        });
    } catch (err) {
        if (err.status === 503) return res.status(503).json({ error: "Service unavailable. Please try again later." });
        throw err;
    }

    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
    res.json({ message: 'Reset link sent to your email.' });
});

// --- NEW: Reset Password ---
router.post('/reset-password', emailLimit(10), async (req, res) => {
    const { email, token, newPassword } = req.body || {};
    if (typeof email !== 'string' || typeof token !== 'string' || !token || typeof newPassword !== 'string'
        || newPassword.length < 8 || Buffer.byteLength(newPassword) > 72)
        return res.status(400).json({ error: 'Enter a valid reset token and a password of at least 8 characters and at most 72 bytes.' });

    const outcome = await serializedTransaction('reset', async connection => {
        const [[record]] = await connection.query(`SELECT Reset_id, token_hash, is_used, expires_at > NOW() AS valid
            FROM password_resettable WHERE email = ? ORDER BY created_at DESC, Reset_id DESC LIMIT 1 FOR UPDATE`, [email]);
        if (!record || record.is_used || !record.valid || !await bcrypt.compare(token, record.token_hash))
            return 'Invalid or expired reset token.';
        const [residents] = await connection.query('SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ? FOR UPDATE', [email]);
        const [officials] = await connection.query('SELECT official_id FROM Barangay_OfficialsTable WHERE email_address = ? FOR UPDATE', [email]);
        if (residents.length + officials.length !== 1) return 'Contact the barangay office to verify the account for this email.';
        const hash = await bcrypt.hash(newPassword, 10);
        if (residents.length) await connection.query('UPDATE Resident_ProfileTable SET password_hash = ? WHERE resident_id = ?', [hash, residents[0].resident_id]);
        else await connection.query('UPDATE Barangay_OfficialsTable SET password_hash = ? WHERE official_id = ?', [hash, officials[0].official_id]);
        await connection.query('UPDATE password_resettable SET is_used = 1 WHERE email = ? AND is_used = 0', [email]);
        await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (0, ?, ?)',
            ['Password Successfully Reset', `Password reset for ${email}`]);
        return null;
    });
    if (outcome) return res.status(400).json({ error: outcome });
    res.json({ message: 'Password updated successfully!' });
});

export default router;
