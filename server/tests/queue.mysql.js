import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mysql from 'mysql2';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import 'dotenv/config';

// Test account and mail traffic are confined to this process and its disposable schema.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomUUID();
const { default: app } = await import('../server.js');
const { default: db } = await import('../db.js');
const schema = 'fortune_test_' + randomUUID().replaceAll('-', '');
const config = { host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD };
const api = request(app);
function auth(role, id) { return 'Bearer ' + jwt.sign({ role, id }, process.env.JWT_SECRET); }

test('Booking, capacity, queue, payment and release on an isolated MySQL schema', async t => {
    const admin = mysql.createConnection(config).promise();

    await admin.query('CREATE DATABASE ??', [schema]);
    const pool = mysql.createPool({ ...config, database: schema });
    const sql = pool.promise();
    t.after(async () => {
        await sql.end();
        try { await admin.query('DROP DATABASE ??', [schema]); } finally { await admin.end(); }
    });
    // Use only schema definitions from the installation dump, never resident records.
    const dump = await readFile(new URL('../../database/barangay_system.sql', import.meta.url), 'utf8');
    for (const [ddl] of dump.matchAll(/^(?:CREATE TABLE|ALTER TABLE) [\s\S]*?;/gm)) await sql.query(ddl);
    db.execute = pool.execute.bind(pool);
    db.query = pool.query.bind(pool);
    db.promise = () => sql;
    for (const id of [1, 2, 3]) {
        await sql.query(`INSERT INTO resident_profiletable
            (resident_id,first_name,last_name,date_of_birth,addres_street,contact_number,email_address,password_hash,account_status)
            VALUES (?,'Test','Resident','1990-01-01','Test','000',?,'unused','Active')`, [id, id + '@example.invalid']);
    }
    await sql.query("INSERT INTO barangay_officialstable (official_id,username,role,password_hash,can_review) VALUES (1,'staff','Staff','unused',1)");
    await sql.query("INSERT INTO barangay_officialstable (official_id,username,role,password_hash) VALUES (2,'admin','Admin','unused')");
    await sql.query("INSERT INTO document_templatetable (doc_type_id,doc_name) VALUES (1,'Test certificate')");
    const dates = await api.get('/api/requests/available-dates').expect(200);
    const day = dates.body[0].date;
    const submit = (id, date = day) => api.post('/api/requests/submit').set('Authorization', auth('Resident', id))
        .send({ doc_type_id: 1, scheduled_date: date, purpose: 'Test' });
    const staff = auth('Staff', 1);
    const put = (path, data) => api.put('/api/staff/' + path).set('Authorization', staff).send(data);
    await submit(1, '2000-01-01').expect(400);
    await sql.query('INSERT INTO date_specific_limitstable (specific_date,document_limit) VALUES (?,0)', [day]);
    await submit(1).expect(403);
    await sql.query('UPDATE date_specific_limitstable SET document_limit=1 WHERE specific_date=?', [day]);
    const bookings = await Promise.all([submit(1), submit(2)]);
    assert.deepEqual(bookings.map(r => r.status).sort(), [200,403]);
    const [[first]] = await sql.query('SELECT request_id,resident_id FROM document_requesttable');
    await api.put('/api/requests/cancel/' + first.request_id).set('Authorization', auth('Resident',first.resident_id)).expect(200);
    const booking = await submit(3).expect(200);
    assert.equal(booking.body.queue_number, 2);
    // Include a current-day ticket even when the test is run on a Sunday.
    const [[ticket]] = await sql.query("SELECT q.queue_id,r.request_id FROM queue_managementtable q JOIN document_requesttable r USING(request_id) WHERE r.status='Pending'");
    await sql.query('UPDATE document_requesttable SET pick_up_date=DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR) WHERE request_id=?', [ticket.request_id]);
    const callTicket = () => api.put('/api/queue/call/'+ticket.queue_id).set('Authorization',staff);
    await callTicket().expect(200);
    await callTicket().expect(409);
    const [[active]] = await sql.query("SELECT request_id FROM document_requesttable WHERE status='Pending'");
    const id = active.request_id;
    await submit(3, dates.body[1].date).expect(403);
    await put('generate-or/' + id,{orNumber:'TEST-1'}).expect(409);
    await put('update-status/' + id,{status:'Waiting for Printing'}).expect(200);
    await put('update-status/' + id,{status:'Ready for Pickup'}).expect(200);
    await put('update-status/' + id,{status:'Released',orNumber:'TEST-1'}).expect(400);
    await put('generate-or/' + id,{orNumber:'TEST-1'}).expect(200);
    await put('generate-or/' + id,{orNumber:'TEST-2'}).expect(409);
    await put('update-status/' + id,{status:'Released',orNumber:'TEST-1'}).expect(200);
    const [[completed]] = await sql.query('SELECT service_status FROM queue_managementtable WHERE request_id=?',[id]);
    assert.equal(completed.service_status,'Completed');
    await put('reject/' + id,{reason:'Stale screen'}).expect(409);
    const history = await api.get('/api/requests/history/3').set('Authorization',auth('Resident',3)).expect(200);
    assert.equal(history.body[0].status,'Released');
    await api.get('/api/queue/today').set('Authorization',auth('Resident',3)).expect(403);
    const queue = await api.get('/api/queue/today').set('Authorization',staff).expect(200);
    assert.equal(queue.body.length,0);
    const reads = [
        ['Admin', ['/admin/dashboard-stats','/admin/accounts','/admin/document-templates','/admin/staff-list','/admin/audit-logs','/admin/pending-residents','/admin/analytics','/settings/daily-limit','/settings/date-limits']],
        ['Staff', ['/staff/pending-requests','/staff/print-details/'+id,'/staff/print-data/'+id,'/staff/receipt/'+id,'/staff/document-records','/staff/profile/1','/staff/dashboard-stats']],
        ['Resident', ['/auth/profile/1','/requests/latest/1','/requests/documents']]
    ];
    for (const [role, paths] of reads) {
        for (const path of paths) await api.get('/api'+path).set('Authorization',auth(role,role === 'Admin' ? 2 : 1)).expect(200);
    }
    await sql.query('UPDATE document_templatetable SET requires_attachment=1 WHERE doc_type_id=1');
    await submit(1,dates.body[1].date).expect(400);
    await sql.query('UPDATE document_templatetable SET requires_attachment=0, available=0 WHERE doc_type_id=1');
    await submit(1,dates.body[1].date).expect(400);
    await sql.query('UPDATE document_templatetable SET available=1 WHERE doc_type_id=1');
    const token = randomUUID();
    await sql.query('INSERT INTO password_resettable (email,token_hash,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))',
        ['1@example.invalid',await bcrypt.hash(token,4)]);
    const reset = () => api.post('/api/auth/reset-password').send({email:'1@example.invalid',token,newPassword:'local-test-only'});
    await sql.query("UPDATE barangay_officialstable SET email_address='1@example.invalid' WHERE official_id=1");
    await reset().expect(400);
    await sql.query("UPDATE barangay_officialstable SET email_address=NULL WHERE official_id=1");
    await reset().expect(200);
    await reset().expect(400);
    const administrator = auth('Admin',2);
    await sql.query("UPDATE resident_profiletable SET account_status='Pending' WHERE resident_id=1");
    await api.get('/api/auth/profile/1').set('Authorization',auth('Resident',1)).expect(401);
    await api.put('/api/admin/approve-resident/1').set('Authorization',administrator).expect(200);
    await api.put('/api/admin/reject-resident/1').set('Authorization',administrator).send({reason:'Stale review'}).expect(409);
    await api.get('/api/auth/profile/1').set('Authorization',auth('Resident',1)).expect(200);
    await api.put('/api/admin/accounts/update').set('Authorization',administrator).send({
        id:1,account_type:'official',full_name:'Updated Staff',username:'renamed-staff'
    }).expect(200);
    const [[updatedStaff]] = await sql.query('SELECT username FROM barangay_officialstable WHERE official_id=1');
    assert.equal(updatedStaff.username,'renamed-staff');
    await api.put('/api/admin/staff/1/toggle-status').set('Authorization',administrator).send({status:'Suspended'}).expect(200);
    await api.get('/api/staff/document-records').set('Authorization',staff).expect(401);
    await sql.query("CREATE TRIGGER simulate_queue_failure BEFORE INSERT ON queue_managementtable FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test queue failure'");
    await submit(1, dates.body[1].date).expect(500);
    const [[counts]] = await sql.query('SELECT COUNT(*) AS n FROM document_requesttable');
    assert.equal(counts.n,2);
    await sql.query('DROP TRIGGER simulate_queue_failure');
    await t.test('two residents booking the same date concurrently receive distinct tickets', async () => {
        const date = dates.body[1].date;
        const residents = [1, 2];
        const responses = await Promise.all(residents.map(id => submit(id, date).expect(200)));
        const numbers = responses.map(response => response.body.queue_number);
        assert.deepEqual([...numbers].sort((a, b) => a - b), [1, 2]);
        const [tickets] = await sql.query(
            'SELECT resident_id, daily_sequence_no FROM document_requesttable JOIN queue_managementtable USING(request_id) WHERE pick_up_date=? ORDER BY resident_id',
            [date]
        );
        assert.deepEqual(tickets.map(ticket => [ticket.resident_id, ticket.daily_sequence_no]),
            residents.map((id, index) => [id, numbers[index]]));
    });
});
