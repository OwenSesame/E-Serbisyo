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
app.use(express.json());
app.use('/uploads', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
}, verifyToken, requireRole(['Staff', 'Admin']), express.static('uploads', { index: false, cacheControl: false }));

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
    if (err.status === 503) return res.status(503).json({ error: err.message });
    console.error('Express Error:', err.stack);
    res.status(500).json({ error: 'Something went wrong on the server!' });
});

// Prevent Node.js from crashing on uncaught exceptions
process.on('uncaughtException', (err) => {
    console.error('CRITICAL ERROR - Uncaught Exception:', err);
    // You can optionally log this to a file instead of crashing
});

// Prevent Node.js from crashing on unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
    console.error('CRITICAL ERROR - Unhandled Rejection at:', promise, 'reason:', reason);
});

const PORT = process.env.PORT || 5000;

// Only listen if not in a test environment
if (process.env.NODE_ENV !== 'test') {
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

export default app;