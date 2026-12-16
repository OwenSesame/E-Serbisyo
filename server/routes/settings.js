import express from 'express';
import db from '../db.js';

import { serializedTransaction } from '../utils/serializedTransaction.js';

async function saveSetting(sql, params, user, details) {
    return serializedTransaction('settings', async connection => {
        const [result] = await connection.query(sql, params);
        if (result.affectedRows || !sql.startsWith('DELETE')) {
            await connection.query('INSERT INTO audits_logstable (user_id, action_type, details) VALUES (?, ?, ?)',
                [user, 'System Configuration', details]);
        }
        return result;
    });
}

const router = express.Router();

// GET: Fetch Default Daily Limit
router.get('/daily-limit', async (req, res) => {
    const sql = `SELECT setting_value FROM system_settingstable WHERE setting_key = 'DEFAULT_DAILY_LIMIT'`;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        let limit = 50; // Fallback
        if (results.length > 0) {
            limit = parseInt(results[0].setting_value, 10);
        }
        res.json({ limit });
    });
});

// PUT: Update Default Daily Limit
router.put('/daily-limit', async (req, res) => {
    const { limit } = req.body;
    if (!Number.isSafeInteger(Number(limit)) || Number(limit) < 1) return res.status(400).json({ error: 'Enter a positive daily limit.' });
    
    await saveSetting(`INSERT INTO system_settingstable (setting_key, setting_value, description)
        VALUES ('DEFAULT_DAILY_LIMIT', ?, 'Default daily transaction limit for document requests.')
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [String(limit)], req.user.id,
        `Admin updated the default daily limit to ${limit}`);
    res.json({ message: 'Default limit updated successfully!' });
});

// GET: Fetch all date-specific limits
router.get('/date-limits', async (req, res) => {
    db.query(`SELECT * FROM Date_Specific_LimitsTable ORDER BY specific_date ASC`, (err, results) => {
        if (err) return res.status(500).json({ error: "Database error" });
        res.json(results);
    });
});

// POST: Add or update a date-specific limit
router.post('/date-limits', async (req, res) => {
    const { date, limit, reason } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || limit == null || limit === '' || !Number.isSafeInteger(Number(limit)) || Number(limit) < 0)
        return res.status(400).json({ error: 'Enter a date and a nonnegative limit.' });
    const sql = `INSERT INTO Date_Specific_LimitsTable (specific_date, document_limit, reason) 
                 VALUES (?, ?, ?) 
                 ON DUPLICATE KEY UPDATE document_limit = VALUES(document_limit), reason = VALUES(reason)`;
    
    await saveSetting(sql, [date, limit, reason], req.user.id, `Admin set specific limit for ${date} to ${limit} (${reason})`);
    res.json({ message: 'Date limit added/updated successfully!' });
});

// DELETE: Remove a date-specific limit
router.delete('/date-limits/:id', async (req, res) => {
    const { id } = req.params;
    
    const result = await saveSetting('DELETE FROM Date_Specific_LimitsTable WHERE id = ?', [id],
        req.user.id, `Admin deleted date limit with ID ${id}`);
    if (!result.affectedRows) return res.status(404).json({ error: 'Date exception not found.' });
    res.json({ message: 'Date limit deleted successfully!' });
});

export default router;
