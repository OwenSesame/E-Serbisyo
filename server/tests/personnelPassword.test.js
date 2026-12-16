import { sessionTag } from '../middleware/authMiddleware.js';
import request from 'supertest';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import db from '../db.js';

const endpoint = '/api/auth/personnel/password';
const original = 'original-test-pass';
const replacement = 'updated-test-pass';

function change(role, currentPassword = original) {
    const token = jwt.sign({ sid:'fixture', session: sessionTag('unused'), id: 7, role }, process.env.JWT_SECRET);
    return request(app).put(endpoint).set('Authorization', 'Bearer ' + token)
        .send({ currentPassword, newPassword: replacement, official_id: 99 });
}

describe('Personnel password changes', () => {
    let stored;
    beforeEach(async () => {
        db.execute = (_sql, _params, callback) => callback(null, [{ id: 1, password_hash: "unused" }]);
        stored = await bcrypt.hash(original, 4);
        db.mockQuery((sql, params, callback) => {
            if (sql.startsWith('SELECT')) {
                expect(params[0]).toBe(7);
                return callback(null, [{ password_hash: stored }]);
            }
            const [hash, id, role, previous] = params;
            expect(id).toBe(7);
            expect(['Staff', 'Admin']).toContain(role);
            expect(previous).toBe(stored);
            stored = hash;
            callback(null, { affectedRows: 1 });
        });
    });

    it.each(['Staff', 'Admin'])('changes the signed-in %s account password', async role => {
        expect((await change(role)).status).toBe(204);
        expect(await bcrypt.compare(replacement, stored)).toBe(true);
        expect(await bcrypt.compare(original, stored)).toBe(false);
    });

    it('requires the correct current password', async () => {
        expect((await change('Staff', 'unrelated')).status).toBe(400);
        expect(await bcrypt.compare(original, stored)).toBe(true);
    });

    it('requires an authenticated personnel account', async () => {
        expect((await request(app).put(endpoint)).status).toBe(401);
        expect((await change('Resident')).status).toBe(403);
    });
});
