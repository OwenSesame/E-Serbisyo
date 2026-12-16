import db from './db.js';
import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { verifyToken, requireRole } from './middleware/authMiddleware.js';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

import authRoutes from './routes/auth.js';
import requestRoutes from './routes/requests.js';
import staffRoutes from './routes/staff.js';
import queueRoutes from './routes/queue.js';
import adminRoutes from './routes/admin.js';
import settingsRoutes from './routes/settings.js';

const app = express();

app.use(cors());
app.use(['/api','/uploads'], (req,res,next) => {
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    next();
});
app.use(express.json());
app.get('/uploads/:filename', verifyToken, requireRole(['Staff','Admin']), async (req,res) => {
    if (!req.user.canReview) return res.sendStatus(403);
    const name = req.params.filename;
    if (/[\\/:]/.test(name) || !/\.(jpe?g|png|pdf)$/i.test(name)) return res.sendStatus(404);
    const file = 'uploads/' + name;
    const [rows] = await db.promise().query(`
        SELECT 1 FROM document_requesttable r JOIN resident_profiletable p USING(resident_id)
        WHERE r.status='Pending' AND ? IN (REPLACE(r.requirement_file,CHAR(92),'/'),
            REPLACE(r.authorization_proof,CHAR(92),'/'),REPLACE(p.id_proof_image,CHAR(92),'/'))
        UNION ALL SELECT 1 FROM resident_profiletable WHERE ? AND REPLACE(id_proof_image,CHAR(92),'/')=? LIMIT 1`,
        [file, req.user.role === 'Admin', file]);
    if (!rows.length) return res.sendStatus(404);
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.sendFile(name, {root: 'uploads', cacheControl: false});
});
app.use('/uploads', verifyToken, (req,res) => res.sendStatus(404));

// Set up routes
app.use('/api/auth', authRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/queue', verifyToken, queueRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', verifyToken, requireRole(['Admin']), settingsRoutes);

const frontend = fileURLToPath(new URL('../client-vue/dist/', import.meta.url));
app.use(express.static(frontend));
app.get(/^(?!\/(?:api|uploads|assets)(?:\/|$)).*/, (req, res, next) => {
    if (path.extname(req.path) || !req.accepts('html')) return next();
    res.sendFile(path.join(frontend, 'index.html'));
});

// Global error handling middleware for Express
app.use((err, req, res, next) => {
    if (err.name === 'MulterError') {
        return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be 5 MB or smaller.' : 'Unsupported file or unexpected upload field.' });
    }
    if (['ECONNREFUSED','ETIMEDOUT','PROTOCOL_CONNECTION_LOST','ECONNRESET','ER_CON_COUNT_ERROR'].includes(err.code) || err.message === 'Queue limit reached.') {
        res.set('Retry-After', '10');
        return res.status(503).json({error:'Database temporarily unavailable. Refresh before trying again.'});
    }
    if (err.status === 503) return res.status(503).json({ error: 'Service unavailable. Please try again.' });
    if ([400,404,413].includes(err.status)) return res.status(err.status).json({error:'Invalid request or unavailable file.'});
    console.error('Express Error:', err.code || err.name);
    res.status(500).json({ error: 'Something went wrong on the server!' });
});

// Prevent Node.js from crashing on uncaught exceptions
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err.code || err.name);
    // You can optionally log this to a file instead of crashing
});

// Prevent Node.js from crashing on unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled rejection:', reason?.code || reason?.name);
});

const PORT = process.env.PORT || 5000;

// Only listen if not in a test environment
if (process.env.NODE_ENV !== 'test') {
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

export default app;