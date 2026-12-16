import { createHmac } from 'node:crypto';
import db from '../db.js';
import jwt from 'jsonwebtoken';

export function sessionTag(hash) {
    return createHmac('sha256', process.env.JWT_SECRET).update('session:' + hash).digest('base64url');
}

/**
 * Middleware to extract and verify the JWT token from the Authorization header.
 * Attaches the decoded token payload to req.user.
 */
export const verifyToken = (req, res, next) => {
    // 1. Get the token from the header
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        return res.status(401).json({ error: "Access Denied: No token provided." });
    }

    const token = authHeader.split(' ')[1]; // Format is "Bearer <token>"
    if (!token) {
        return res.status(401).json({ error: "Access Denied: Malformed token." });
    }

    // 2. Verify the token
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (typeof decoded.sid !== 'string' || !decoded.sid) return res.sendStatus(401);
        const resident = decoded.role === 'Resident';
        const sql = resident
            ? "SELECT resident_id, password_hash FROM resident_profiletable WHERE resident_id = ? AND account_status = 'Active'"
            : "SELECT official_id, password_hash, can_review FROM barangay_officialstable WHERE official_id = ? AND role = ? AND account_status = 'Active'";
        const active = ' AND EXISTS (SELECT 1 FROM auth_sessions WHERE session_id=? AND account_role=? AND account_id=? AND last_activity > NOW(3)-INTERVAL 15 MINUTE AND expires_at > NOW(3))';
        const identity = resident ? [decoded.id] : [decoded.id, decoded.role];
        db.execute(sql + active, [...identity,decoded.sid,decoded.role,decoded.id], (err, accounts) => {
            if (err) return next(err);
            if (!accounts.length || !accounts[0].password_hash || decoded.session !== sessionTag(accounts[0].password_hash)) return res.status(401).json({ error: 'This session is no longer active. Please sign in again.' });
            req.user = { ...decoded, canReview: decoded.role === 'Admin' || !!accounts[0].can_review };
            next();
        }); // Proceed to the next middleware or route handler
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: "Session expired. Please log in again." });
        }
        return res.status(401).json({ error: "Invalid token." });
    }
};

/**
 * Middleware factory to enforce Role-Based Access Control (RBAC).
 * @param {string[]} allowedRoles - Array of roles permitted to access the route.
 */
export const requireRole = (allowedRoles) => {
    return (req, res, next) => {
        // req.user must exist (meaning verifyToken ran before this)
        if (!req.user || !req.user.role) {
            return res.status(401).json({ error: "Access Denied: Authentication required." });
        }

        // Check if the user's role is in the allowed list
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({ error: "Forbidden: You do not have permission to perform this action." });
        }

        next(); // User has the required role, proceed
    };
};
