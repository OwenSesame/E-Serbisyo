import express from 'express';
import bcrypt from 'bcrypt';
import { verifyToken, requireRole } from '../middleware/authMiddleware.js';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import multer from 'multer';
import { serializedTransaction } from '../utils/serializedTransaction.js';
import { promisify } from 'node:util';
import crypto from 'crypto';
import transporter from '../utils/mailer.js';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { processIDPhoto } from '../utils/imageProcessor.js';

// RATE LIMITING CONFIGURATION (Feature 1)
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Increased max limit to prevent DoS, but let our custom logic handle specific lockouts
    message: { error: "Security Alert: Too many requests. Please try again later." },
    standardHeaders: true,
    legacyHeaders: false,
});

// IN-MEMORY LOGIN ATTEMPT TRACKER
const loginAttempts = new Map();

// Configure where and how to save images
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/'); // Saves to the folder we just created
    },
    filename: (req, file, cb) => {
        // Renames the file to the current timestamp so names never clash
        cb(null, Date.now() + '-' + file.originalname); 
    }
});
// SECURE FILE UPLOAD CONFIGURATION (Feature 2)
const fileFilter = (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);

    if (mimetype && extname) {
        return cb(null, true);
    } else {
        cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "Security Error: Only .png, .jpg and .jpeg files are allowed!"));
    }
};

const upload = multer({ 
    storage, 
    fileFilter,
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB Limit
});

const router = express.Router();

// REGISTRATION ROUTE (Now with Image Upload)
// We add upload.single('id_proof') as a middleware
router.post('/register', upload.single('id_proof'), async (req, res) => {
    const { firstName, lastName, middleName, dateOfBirth, civilStatus, address, contactNumber, email, password } = req.body;

    // Catch the image path if a file was uploaded
    let idProofImage = req.file ? req.file.path : null;
    
    // FEATURE 14: Process the uploaded photo asynchronously
    if (idProofImage) {
        idProofImage = await processIDPhoto(idProofImage);
    }

    // FEATURE/BR19: Explicit Duplicate Email Verification
    const checkEmailSql = `SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ?`;
    db.query(checkEmailSql, [email], async (checkErr, checkRes) => {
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

            db.query(sql, [firstName, lastName, middleName, dateOfBirth, civilStatus, address, contactNumber, email, hashedPassword, idProofImage, 'Pending'], (err, result) => {
                if (err) {
                    console.error(err);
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
    let attemptData = loginAttempts.get(identifier) || { count: 0, lockUntil: 0 };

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
            console.error("SQL Error:", err); // This prints the EXACT error in your terminal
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
            loginAttempts.set(identifier, attemptData);
            
            if (lockDuration > 0) {
                const min = lockDuration / 60000;
                return res.status(429).json({ error: `Too many failed attempts. Account locked for ${min} minute(s).` });
            }
            
            return res.status(400).json({ error: "Invalid credentials" });
        };

        if (result.length === 0) return handleFailedAttempt(); // Treat non-existent user as failed attempt to prevent enumeration

        const user = result[0];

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

        // 4. Verify Password
        const validPassword = await bcrypt.compare(password, user.password_hash);
        if (!validPassword) return handleFailedAttempt();

        // 5. Generate Token and send response
        // On successful login, clear the attempts tracking for this user
        loginAttempts.delete(identifier);
        
        // Note: Residents use 'resident_id', Officials use 'official_id'
        const userId = dbRole === 'Resident' ? user.resident_id : user.official_id;
        const token = jwt.sign({ id: userId, role: dbRole }, process.env.JWT_SECRET, { expiresIn: '1h' });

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
    keyGenerator: req => String(req.user.id),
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
router.put('/profile/change-password/:id', async (req, res) => {
    const { currentPassword, newPassword } = req.body;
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
            const updateSql = `UPDATE Resident_ProfileTable SET password_hash = ? WHERE resident_id = ?`;
            db.query(updateSql, [hashedPassword, residentId], (updateErr) => {
                if (updateErr) return res.status(500).json({ error: "Failed to update password" });
                res.json({ message: "Password updated successfully!" });
            });
        } catch (hashError) {
            res.status(500).json({ error: "Error encrypting new password." });
        }
    });
});

// --- NEW: Forgot Password (Residents and Staff) ---
router.post('/forgot-password', (req, res) => {
    const { email } = req.body;
    
    // 1. Check if resident exists
    db.query(`SELECT first_name FROM Resident_ProfileTable WHERE email_address = ?`, [email], (err, resResults) => {
        if (err) return res.status(500).json({ error: "Database error" });
        
        let userName = null;
        if (resResults.length > 0) {
            userName = resResults[0].first_name;
            processReset(userName);
        } else {
            // Check Staff Table
            db.query(`SELECT full_name FROM barangay_officialstable WHERE email_address = ?`, [email], (err2, offResults) => {
                if (err2 || offResults.length === 0) return res.status(404).json({ error: "No account found with this email" });
                userName = offResults[0].full_name;
                processReset(userName);
            });
        }
        
        function processReset(firstName) {
        
        // 2. Generate secure token
        const resetToken = crypto.randomBytes(32).toString('hex');
        
        // 3. Hash token for secure database storage
        const salt = bcrypt.genSaltSync(10);
        const hashedToken = bcrypt.hashSync(resetToken, salt);
        
        // Expiration time: 1 hour from now
        const expiresAt = new Date(Date.now() + 3600000); 

        // 4. Save to database
        const sql = `INSERT INTO password_resettable (email, token_hash, expires_at, ip_request) VALUES (?, ?, ?, ?)`;
        db.query(sql, [email, hashedToken, expiresAt, req.ip], (insertErr) => {
            if (insertErr) {
                console.error(insertErr);
                return res.status(500).json({ error: "Failed to generate reset request" });
            }
            
            // 5. Send Email
            const origin = process.env.PUBLIC_APP_URL || 'http://127.0.0.1:5000';
            const resetLink = `${origin}/reset-password/${resetToken}?email=${encodeURIComponent(email)}`;
            
            const mailOptions = {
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
            };
            
            transporter.sendMail(mailOptions, (mailErr) => {
                if (mailErr) return res.status(503).json({ error: "Unable to send the reset email. Please try again later." });
                
                // 6. Audit Log (System User = 0)
                const logSql = `INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)`;
                db.query(logSql, [0, 'Password Reset Requested', `User ${firstName} (${email}) requested a password reset.`], () => {
                    res.json({ message: "Reset link sent to your email." });
                });
            });
        });
        }
    });
});

// --- NEW: Reset Password ---
router.post('/reset-password', async (req, res) => {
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
