import { sessionTag } from '../middleware/authMiddleware.js';
import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../server.js';
import db from '../db.js';
import { bookingDates } from '../utils/bookingDates.js';
import jwt from 'jsonwebtoken';
// No ESM unsupported jest.mocks

// Helper to generate a valid test token
const generateTestToken = (userId, role) => {
    return jwt.sign({ sid:'fixture', session: sessionTag('unused'), id: userId, role: role }, process.env.JWT_SECRET || 'testsecret', { expiresIn: '1h' });
};

describe('Requests Routes (BR4)', () => {
    
    // Provide a fallback JWT_SECRET if missing during tests
    beforeAll(() => {
        process.env.JWT_SECRET = 'testsecret';
    });

    beforeEach(() => {
        db.execute = (_sql, _params, callback) => callback(null, [{ id: 1, password_hash: "unused" }]);
        jest.clearAllMocks();
        const connection = {
            beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(),
            query: async (sql, params) => {
                if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
                return [await new Promise((resolve, reject) => db.query(sql, params, (err, rows) => err ? reject(err) : resolve(rows)))];
            }
        };
        db.promise = () => ({ getConnection: async () => connection });
    });

    it('should reject document submission if there is an active request (BR4)', async () => {
        // Mock DB: Simulate finding an existing 'Pending' request for this user and doc type
        db.mockQuery((sql, params, callback) => {
            const cb = typeof params === 'function' ? params : callback;
            if (sql.includes('SELECT request_id FROM Document_RequestTable')) {
                // Return an active request to trigger the anti-spam error
                return cb(null, [{ request_id: 101 }]); 
            }
            if (sql.includes('SELECT res.first_name')) return cb(null, [{ doc_name: 'Clearance' }]);
            cb(null, []);
        });

        const token = generateTestToken(55, 'Resident');

        const response = await request(app)
            .post('/api/requests/submit')
            .set('Authorization', `Bearer ${token}`)
            .send({
                doc_type_id: 1,
                purpose: 'Employment',
                scheduled_date: bookingDates()[0].date
            });

        expect(response.status).toBe(403);
        expect(response.body.error).toBe('Anti-Spam Alert: You already have an active request for this document type in the queue!');
    });

    it('should successfully submit a request if no active duplicate exists', async () => {
        db.mockQuery((sql, params, callback) => {
            const cb = typeof params === 'function' ? params : callback;
            if (sql.includes('SELECT request_id FROM Document_RequestTable')) {
                // No active duplicate
                return cb(null, []); 
            }
            if (sql.includes('SELECT res.first_name')) {
                // Name resolution mock
                return cb(null, [{ first_name: 'Test', last_name: 'Resident', doc_name: 'Barangay Clearance' }]);
            }
            if (sql.includes('AS dayLimit')) return cb(null, [{ dayLimit: 50, booked: 5 }]);
            if (sql.includes('AS nextNumber')) return cb(null, [{ nextNumber: 6 }]);
            if (sql.includes('INSERT INTO Document_RequestTable')) {
                return cb(null, { insertId: 200 });
            }
            if (sql.includes('INSERT INTO Queue_ManagementTable')) {
                return cb(null, { insertId: 300 });
            }
            if (sql.includes('INSERT INTO Audit_LogsTable')) {
                return cb(null, { insertId: 400 });
            }
            cb(null, []);
        });

        const token = generateTestToken(55, 'Resident');

        const response = await request(app)
            .post('/api/requests/submit')
            .set('Authorization', `Bearer ${token}`)
            .send({
                doc_type_id: 1,
                purpose: 'Employment',
                scheduled_date: bookingDates()[0].date
            });

        expect(response.status).toBe(200);
        expect(response.body.message).toBe('Application submitted successfully');
        expect(response.body.queue_number).toBe(6); // 5 existing + 1
    });

    it('should reject request if the daily limit is reached', async () => {
        db.mockQuery((sql, params, callback) => {
            const cb = typeof params === 'function' ? params : callback;
            if (sql.includes('SELECT request_id FROM Document_RequestTable')) {
                return cb(null, []); 
            }
            if (sql.includes('SELECT res.first_name')) {
                return cb(null, [{ first_name: 'Test', last_name: 'Resident', doc_name: 'Barangay Clearance' }]);
            }
            if (sql.includes('AS dayLimit')) return cb(null, [{ dayLimit: 10, booked: 10 }]);
            cb(null, []);
        });

        const token = generateTestToken(55, 'Resident');

        const response = await request(app)
            .post('/api/requests/submit')
            .set('Authorization', `Bearer ${token}`)
            .send({
                doc_type_id: 1,
                purpose: 'Employment',
                scheduled_date: bookingDates()[0].date
            });

        expect(response.status).toBe(403);
        expect(response.body.error).toContain('is already full. Please select another date.');
    });

    it('should reject for-others submission if requested_for_name is missing', async () => {
        const token = generateTestToken(55, 'Resident');

        const response = await request(app)
            .post('/api/requests/submit')
            .set('Authorization', `Bearer ${token}`)
            .field('doc_type_id', 1)
            .field('purpose', 'Employment')
            .field('scheduled_date', bookingDates()[0].date)
            .field('requested_for_others', 'true')
            .attach('authorization_proof', Buffer.from('fake auth proof'), 'auth.png');

        expect(response.status).toBe(400);
        expect(response.body.error).toBe('Please enter the full name of the person this document is for.');
    });

    it('should reject for-others submission if authorization_proof is missing', async () => {
        const token = generateTestToken(55, 'Resident');

        const response = await request(app)
            .post('/api/requests/submit')
            .set('Authorization', `Bearer ${token}`)
            .field('doc_type_id', 1)
            .field('purpose', 'Employment')
            .field('scheduled_date', bookingDates()[0].date)
            .field('requested_for_others', 'true')
            .field('requested_for_name', 'Maria Dela Cruz');

        expect(response.status).toBe(400);
        expect(response.body.error).toBe('Please upload proof of authorization or relationship.');
    });
});

it.each(['file.pdf','file.png','file.jpg'])('rejects invalid document content for %s', async filename => {
    db.execute = (_sql, _params, callback) => callback(null, [{password_hash:'unused'}]);
    const response = await request(app).post('/api/requests/submit')
        .set('Authorization', 'Bearer ' + generateTestToken(55,'Resident'))
        .field({doc_type_id:'1',purpose:'Test',scheduled_date:bookingDates()[0].date})
        .attach('requirement_file',Buffer.from('unreadable content'),filename);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/Unsupported file/);
});
