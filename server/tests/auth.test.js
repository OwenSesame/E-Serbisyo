import transporter from '../utils/mailer.js';
async function issue(email) {
    db.promise = () => ({query: async () => [[]]});
    let code;
    transporter.sendMail = async ({html}) => { code = html.match(/>(\d{6})</)[1]; };
    await request(app).post('/api/auth/send-registration-otp').send({ email }).expect(200);
    return code;
}
import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../server.js';
import db from '../db.js'; // This will be the mocked version because NODE_ENV=test

// No ESM unsupported jest.mocks

describe('Auth Routes (BR19)', () => {
    
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should reject registration if the email is already registered (BR19)', async () => {
        // Mock the database to simulate that the email already exists
        db.mockQuery((sql, params, callback) => {
            const cb = typeof params === 'function' ? params : callback;
            if (sql.includes('SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ?')) {
                // Simulate an existing user found
                return cb(null, [{ resident_id: 99 }]); 
            }
            cb(null, []);
        });

        const response = await request(app)
            .post('/api/auth/register')
            .send({
                firstName: 'Test',
                lastName: 'User',
                email: 'duplicate@example.com', otp: await issue('duplicate@example.com'),
                password: 'password123'
            });

        expect(response.status).toBe(409);
        expect(response.body.error).toBe('This email address is already registered. Please log in or reset your password.');
    });

    it('should successfully register a new user if the email is unique', async () => {
        // Mock the database to simulate that the email is unique, and insert succeeds
        let insertCalled = 0;
        db.mockQuery((sql, params, callback) => {
            const cb = typeof params === 'function' ? params : callback;
            if (sql.includes('SELECT resident_id FROM Resident_ProfileTable WHERE email_address = ?')) {
                // No user found (unique email)
                return cb(null, []); 
            }
            if (sql.includes('INSERT INTO Resident_ProfileTable')) {
                insertCalled++;
                return cb(null, { insertId: 100 });
            }
            cb(null, []);
        });

        const response = await request(app)
            .post('/api/auth/register')
            .send({
                firstName: 'New',
                lastName: 'User',
                email: 'unique@example.com', otp: await issue('unique@example.com'),
                password: 'password123'
            });

        expect(response.status).toBe(201);
        expect(response.body.message).toBe('Resident registered successfully with ID!');
        
        // Verify that the insert query was actually called
        expect(insertCalled).toBe(1);
    });
});

it('limits OTP guesses, resends and replay', async () => {
    const email = 'limits@example.invalid';
    const code = await issue(email);
    const submit = otp => request(app).post('/api/auth/register').send({email,otp,password:'test-password'});
    for(let i=0;i<5;i++) await submit('000000').expect(400);
    await submit(code).expect(400);
    const fresh = await issue(email);
    db.mockQuery((sql,params,cb) => cb(null,[]));
    await submit(fresh).expect(201);
    await submit(fresh).expect(400);
    await issue(email);
    await request(app).post('/api/auth/send-registration-otp').send({email}).expect(429);
});
it('handles malformed JSON without disclosing the submitted content', async () => {
    const result = await request(app).post('/api/auth/login').type('json').send('{private-data').expect(400);
    expect(result.text).not.toContain('private-data');
});

it('counts failed logins consistently across case and surrounding spaces', async () => {
    db.mockQuery((sql,params,cb) => cb(null,[]));
    for (const [index,identifier] of ['Test','test',' TEST ','Test','test','TEST'].entries()) {
        await request(app).post('/api/auth/login').send({role:'Staff',identifier,password:'fixture'})
            .expect(index < 4 ? 400 : 429);
    }
});

it('rejects undecodable ID images before inserting a resident', async () => {
    const email = 'invalid-file@example.invalid';
    const otp = await issue(email);
    await request(app).post('/api/auth/register').field({email, otp, password:'test-password'})
        .attach('id_proof',Buffer.from('invalid image'),'photo.jpg').expect(400);
});
