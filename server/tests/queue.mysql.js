import { createRuntimeUser } from '../utils/runtimeUser.js';
import { migratePayments } from '../utils/migratePayments.js';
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
const { sessionTag } = await import('../middleware/authMiddleware.js');
const { default: app } = await import('../server.js');
const { default: db } = await import('../db.js');
const { default: transporter } = await import('../utils/mailer.js');
const schema = 'fortune_test_' + randomUUID().replaceAll('-', '');
const port = Number(process.env.TEST_DB_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535 && port !== 3306, 'Set TEST_DB_PORT to a separate local test instance');
const config = { port, host: '127.0.0.1', user: process.env.TEST_DB_USER || 'root', password: process.env.TEST_DB_PASSWORD || '' };
const api = request(app);
let residentHash = 'unused';
function auth(role, id) { return 'Bearer ' + jwt.sign({ sid:role+id, session: sessionTag(role === 'Resident' && id === 1 ? residentHash : 'unused'), role, id }, process.env.JWT_SECRET); }

test('Booking, capacity, queue, payment and release on an isolated MySQL schema', async t => {
    const admin = mysql.createConnection(config).promise();

    await admin.query('CREATE DATABASE ??', [schema]);
    const pool = mysql.createPool({ ...config, database: schema });
    const sql = pool.promise();
    const appUser = 'app_' + randomUUID().replaceAll('-', '').slice(0,20);
    let runtime;
    t.after(async () => {
        if (runtime) await runtime.promise().end();
        await admin.query("DROP USER IF EXISTS ?@'127.0.0.1'", [appUser]);
        await sql.end();
        try { await admin.query('DROP DATABASE ??', [schema]); } finally { await admin.end(); }
    });
    // Use only schema definitions from the installation dump, never resident records.
    const dump = await readFile(new URL('../../database/barangay_system.sql', import.meta.url), 'utf8');
    for (const [ddl] of dump.matchAll(/^(?:CREATE TABLE|ALTER TABLE) [\s\S]*?;/gm)) await sql.query(ddl);
    const credentials = await createRuntimeUser(admin, schema, appUser);
    runtime = mysql.createPool({ ...credentials, port });
    db.execute = runtime.execute.bind(runtime);
    db.query = runtime.query.bind(runtime);
    db.promise = () => runtime.promise();
    await t.test('application identity has no schema administration or receipt rewriting grants', async () => {
        const [[row]] = await db.promise().query('SELECT CURRENT_USER() AS account');
        assert.equal(row.account, appUser+'@127.0.0.1');
        for (const table of ['payment_receipts','audits_logstable']) {
            await assert.rejects(db.promise().query('DELETE FROM ?? WHERE 1=0',[table]), {code:'ER_TABLEACCESS_DENIED_ERROR'});
        }
        await assert.rejects(db.promise().query('UPDATE payment_receipts SET amount_paid=0 WHERE 1=0'), {code:'ER_TABLEACCESS_DENIED_ERROR'});
        const [grants] = await db.promise().query('SHOW GRANTS');
        assert.doesNotMatch(JSON.stringify(grants), /GRANT (ALL|CREATE|ALTER|DROP)|WITH GRANT OPTION/);
    });
    for (const id of [1, 2, 3]) {
        await sql.query(`INSERT INTO resident_profiletable
            (resident_id,first_name,last_name,date_of_birth,addres_street,contact_number,email_address,password_hash,account_status)
            VALUES (?,'Test','Resident','1990-01-01','Test','000',?,'unused','Active')`, [id, id + '@example.invalid']);
    }
    await sql.query("INSERT INTO barangay_officialstable (official_id,username,role,password_hash,can_review) VALUES (1,'staff','Staff','unused',1)");
    await sql.query("INSERT INTO barangay_officialstable (official_id,username,role,password_hash) VALUES (2,'admin','Admin','unused')");
    await sql.query("INSERT INTO document_templatetable (doc_type_id,doc_name) VALUES (1,'Test certificate')");
    for (const [role,id] of [['Staff',1],['Admin',2],['Resident',1],['Resident',2],['Resident',3]]) {
        await sql.query('INSERT INTO auth_sessions(session_id,account_role,account_id,expires_at) VALUES (?,?,?,NOW()+INTERVAL 1 HOUR)',[role+id,role,id]);
    }
    const dates = await api.get('/api/requests/available-dates').expect(200);
    const day = dates.body[0].date;
    const submit = (id, date = day) => api.post('/api/requests/submit').set('Authorization', auth('Resident', id))
        .send({ doc_type_id: 1, scheduled_date: date, purpose: 'Test' });
    const staff = auth('Staff', 1);
    const put = (path, data) => api.put('/api/staff/' + path).set('Authorization', staff).send(data);
    await submit(1, '2000-01-01').expect(400);
    await sql.query('INSERT INTO date_specific_limitstable (specific_date,document_limit) VALUES (?,0)', [day]);
    const closed = await api.get('/api/requests/available-dates').expect(200);
    assert.equal(closed.body.find(item => item.date === day).isClosed, true);
    await submit(1).expect(403);
    await sql.query('UPDATE date_specific_limitstable SET document_limit=1 WHERE specific_date=?', [day]);
    const bookings = await Promise.all([submit(1), submit(2)]);
    assert.deepEqual(bookings.map(r => r.status).sort(), [200,403]);
    const [[first]] = await sql.query('SELECT request_id,resident_id FROM document_requesttable');
    await api.put('/api/requests/cancel/' + first.request_id).set('Authorization', auth('Resident',first.resident_id)).expect(200);
    async function checkTicket(requestId, expected) {
        const [rows] = await sql.query('SELECT service_status FROM queue_managementtable WHERE request_id=?',[requestId]);
        assert.deepEqual(rows.map(row => row.service_status), [expected]);
    }
    await checkTicket(first.request_id, 'Cancelled');
    await assert.rejects(sql.query('INSERT INTO queue_managementtable(request_id,daily_sequence_no) VALUES (?,99)',[first.request_id]), {code:'ER_DUP_ENTRY'});
    const repeat = await Promise.all([submit(3), submit(3)]);
    assert.deepEqual(repeat.map(r => r.status).sort(), [200,403]);
    const booking = repeat.find(r => r.status === 200);
    assert.equal(booking.body.queue_number, 2);
    // Include a current-day ticket even when the test is run on a Sunday.
    const [[ticket]] = await sql.query("SELECT q.queue_id,r.request_id FROM queue_managementtable q JOIN document_requesttable r USING(request_id) WHERE r.status='Pending'");
    await sql.query('UPDATE document_requesttable SET pick_up_date=DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR) WHERE request_id=?', [ticket.request_id]);
    await t.test('only active reviewers and admins may preview linked uploads', async () => {
        const { default: sharp } = await import('sharp');
        const { processIDPhoto } = await import('../utils/imageProcessor.js');
        const { unlink } = await import('node:fs/promises');
        const buffer = await sharp({create:{width:4,height:4,channels:3,background:'white'}}).png().toBuffer();
        const file = await processIDPhoto({buffer,mimetype:'image/png'});
        try {
            const url = '/api/review-files/request/' + ticket.request_id + '/requirement';
            const preview = token => api.get(url).set('Authorization',token);
            const adminToken = auth('Admin',2);
            await api.get(url).expect(401);
            await preview(staff).expect(404);
            await sql.query('UPDATE document_requesttable SET requirement_file=? WHERE request_id=?',[file,ticket.request_id]);
            await api.get('/'+file).expect(401);
            await api.get('/'+file).set('Authorization',adminToken).expect(404);
            const list = await api.get('/api/staff/pending-requests').set('Authorization',staff).expect(200);
            assert.equal(list.body.find(r=>r.request_id===ticket.request_id).requirement_file.url,url);
            assert.ok(!list.text.includes(file));
            const registration = '/api/review-files/registration/2/id';
            await sql.query("UPDATE resident_profiletable SET id_proof_image=?,account_status='Pending' WHERE resident_id=2",[file]);
            await api.get(registration).set('Authorization',staff).expect(403);
            await api.get(registration).set('Authorization',adminToken).expect(200);
            const approvals = await api.get('/api/admin/pending-residents').set('Authorization',adminToken).expect(200);
            assert.equal(approvals.body[0].id_proof_image.url,registration);
            await sql.query("UPDATE resident_profiletable SET id_proof_image=NULL,account_status='Active' WHERE resident_id=2");
            await api.get(registration).set('Authorization',adminToken).expect(404);
            await preview(auth('Resident',3)).expect(403);
            await preview(auth('Admin',2)).expect(200);
            await preview(staff).expect('Cache-Control',/no-store/).expect('Content-Type',/jpeg/).expect(200);
            await sql.query("UPDATE document_requesttable SET status='Ready to Print' WHERE request_id=?",[ticket.request_id]);
            await preview(staff).expect(404);
            await preview(adminToken).expect(404);
            await sql.query("UPDATE document_requesttable SET status='Pending' WHERE request_id=?",[ticket.request_id]);
            const {PDFDocument} = await import('pdf-lib');
            const doc = await PDFDocument.create();
            doc.addPage().drawText('Review page');
            doc.addPage().drawText('Page two');
            doc.setTitle('Internal test metadata');
            const input = Buffer.from(await doc.save());
            const pdf = await processIDPhoto({buffer:input,mimetype:'application/pdf'});
            try {
                await sql.query('UPDATE document_requesttable SET authorization_proof=? WHERE request_id=?',[pdf,ticket.request_id]);
                const pdfResponse = await api.get(url.replace('requirement','authorization')).set('Authorization',staff)
                    .buffer(true).parse((r,done)=>{const parts=[]; r.on('data',c=>parts.push(c));r.on('end',()=>done(null,Buffer.concat(parts)));})
                    .expect('Content-Type',/pdf/).expect(200);
                const copy = await PDFDocument.load(pdfResponse.body);
                assert.equal(copy.getPageCount(),2);
                assert.equal(copy.getTitle(),undefined);
                assert.notDeepEqual(pdfResponse.body,input);
                assert.deepEqual(await readFile(pdf),input);
            } finally {
                await sql.query('UPDATE document_requesttable SET authorization_proof=NULL WHERE request_id=?',[ticket.request_id]);
                await unlink(pdf);
            }
            await api.post('/api/requests/submit').set('Authorization',auth('Resident',3))
                .field({doc_type_id:'1',scheduled_date:day,purpose:'Test'})
                .attach('requirement_file',Buffer.from('not readable'),'test.pdf').expect(400);
            await sql.query("CREATE TRIGGER fixture_preview_audit_failure BEFORE INSERT ON audits_logstable FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test audit failure'");
            try {
                await preview(staff).expect('Content-Type',/json/).expect(500);
            } finally { await sql.query('DROP TRIGGER fixture_preview_audit_failure'); }
            const events = await api.get('/api/admin/audit-logs').set('Authorization',adminToken).expect(200);
            for(const [action,role] of [['Document Preview','Staff'],['Document Preview','Admin'],['Resident Preview Denied','Resident'],['Resident Upload Rejected','Resident']]) {
                assert.ok(events.body.some(e=>e.action_type===action && e.user_role===role));
            }
            assert.ok(!events.text.includes(file));
            await sql.query('UPDATE barangay_officialstable SET can_review=0 WHERE official_id=1');
            await preview(staff).expect(403);
            await api.get('/api/admin/accounts').set('Authorization',staff).expect(403);
            await api.get('/api/requests/history/2').set('Authorization',auth('Resident',1)).expect(403);
            await api.get('/api/requests/latest/2').set('Authorization',auth('Resident',1)).expect(403);
            await api.get('/api/auth/profile/2').set('Authorization',auth('Resident',1)).expect(403);
        } finally {
            await sql.query('UPDATE barangay_officialstable SET can_review=1 WHERE official_id=1');
            await sql.query('UPDATE document_requesttable SET requirement_file=NULL WHERE request_id=?',[ticket.request_id]);
            await unlink(file);
        }
    });
    async function dashboards(pending, ready, pickup) {
        const adminStats = (await api.get('/api/admin/dashboard-stats').set('Authorization',auth('Admin',2)).expect(200)).body;
        const staffStats = (await api.get('/api/staff/dashboard-stats').set('Authorization',staff).expect(200)).body;
        assert.deepEqual(adminStats.badgeCounts,{pending,ready:ready+pickup,residentApprovals:0});
        assert.equal(adminStats.activeQueue,pending+ready+pickup);
        assert.equal(adminStats.totalResidents,3);
        assert.equal(adminStats.topReasons[0].name,'Test');
        assert.equal(adminStats.frequentDocs[0].value,2);
        assert.deepEqual([staffStats.pending,staffStats.ready,staffStats.pickup],[pending,ready,pickup]);
        assert.equal(staffStats.recentTasks.length, pending+ready+pickup);
        assert.equal(staffStats.canReview,true);
        for (const row of staffStats.recentTasks) assert.deepEqual(Object.keys(row).sort(),['doc_name','first_name','last_name','request_id','status']);
    }
    await dashboards(1,0,0);
    const callTicket = () => api.put('/api/queue/call/'+ticket.queue_id).set('Authorization',staff);
    await callTicket().expect(200);
    await callTicket().expect(409);
    const [[active]] = await sql.query("SELECT request_id FROM document_requesttable WHERE status='Pending'");
    const id = active.request_id;
    await submit(3, dates.body[1].date).expect(403);
    await put('generate-or/' + id,{orNumber:'TEST-1'}).expect(409);
    await put('update-status/' + id,{status:'Waiting for Printing'}).expect(200);
    await dashboards(0,1,0);
    await put('update-status/' + id,{status:'Ready for Pickup'}).expect(200);
    await dashboards(0,0,1);
    await put('update-status/' + id,{status:'Released',orNumber:'TEST-1'}).expect(400);
    await sql.query("UPDATE barangay_officialstable SET full_name='Test Cashier' WHERE official_id=1");
    await sql.query('UPDATE document_templatetable SET base_fee=60 WHERE doc_type_id=1');
    await sql.query("CREATE TRIGGER fixture_payment_date BEFORE INSERT ON audits_logstable FOR EACH ROW SET NEW.timestamp='2024-05-12 09:10:00'");
    await put('generate-or/' + id,{orNumber:'TEST-1'}).expect(200);
    await sql.query('DROP TRIGGER fixture_payment_date');
    await put('generate-or/' + id,{orNumber:'TEST-1'}).expect(200);
    const [payments] = await sql.query("SELECT cashier_id, DATE_FORMAT(paid_at,'%Y-%m-%d %H:%i:%s') AS paid FROM payment_receipts");
    assert.deepEqual(payments,[{cashier_id:1,paid:'2024-05-12 09:10:00'}]);
    const readReceipt = () => api.get('/api/staff/receipt/'+id).set('Authorization',staff).expect(200);
    const original = (await readReceipt()).body;
    assert.equal(original.staff_name, 'Test Cashier');
    await api.get('/api/admin/audit-logs').expect(401);
    await api.get('/api/admin/audit-logs').set('Authorization',auth('Resident',3)).expect(403);
    const auditRows = await api.get('/api/admin/audit-logs').set('Authorization',auth('Admin',2)).expect(200);
    assert.equal(auditRows.body.find(row => row.action_type === 'Payment & OR Generated').user_name, original.staff_name);
    assert.equal(original.payment_date, '2024-05-12');
    assert.equal(original.amount_paid, '60.00');
    await sql.query('UPDATE document_templatetable SET base_fee=95 WHERE doc_type_id=1');
    await put('generate-or/' + id,{orNumber:'TEST-2'}).expect(409);
    await put('update-status/' + id,{status:'Released',orNumber:'TEST-1'}).expect(200);
    await dashboards(0,0,0);
    const [[completed]] = await sql.query('SELECT service_status FROM queue_managementtable WHERE request_id=?',[id]);
    assert.equal(completed.service_status,'Completed');
    const reprint = (await readReceipt()).body;
    assert.equal(reprint.payment_date, original.payment_date);
    assert.equal(reprint.amount_paid, original.amount_paid);
    await sql.query("UPDATE audits_logstable SET details=? WHERE action_type='Payment & OR Generated'",
        [`Cashier received payment (₱60.00) and generated OR #TEST-1 for Test certificate Request #${id} (Resident: Test Resident)`]);
    assert.deepEqual((await readReceipt()).body, reprint);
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
    await api.get('/api/auth/profile/1').set('Authorization',auth('Resident',1)).expect(401);
    residentHash = (await sql.query('SELECT password_hash FROM resident_profiletable WHERE resident_id=1'))[0][0].password_hash;
    await reset().expect(400);
    const administrator = auth('Admin',2);
    await t.test('login and password change revoke old sessions for every role', async () => {
        for (const [role,identifier,table,column,id,url] of [
            ['Admin','admin','barangay_officialstable','official_id',2,'/api/admin/accounts'],
            ['Staff','staff','barangay_officialstable','official_id',1,'/api/staff/profile/1'],
            ['Resident','2@example.invalid','resident_profiletable','resident_id',2,'/api/auth/profile/2']
        ]) {
            const update = hash => sql.query('UPDATE ?? SET password_hash=? WHERE ??=?',[table,hash,column,id]);
            const login = password => api.post('/api/auth/login').send({role,identifier,password}).expect(200);
            const currentPassword = 'legacy8!', newPassword = 'test-replacement';
            await update(await bcrypt.hash(currentPassword,4));
            try {
                const issue = async () => 'Bearer '+(await login(currentPassword)).body.token;
                const expired = await issue();
                const sid = jwt.decode(expired.slice(7)).sid;
                await sql.query('UPDATE auth_sessions SET last_activity=NOW()-INTERVAL 16 MINUTE WHERE session_id=?',[sid]);
                await api.get(url).set('Authorization',expired).expect(401);
                await api.post('/api/auth/session/activity').set('Authorization',expired).expect(401);
                const other = await issue();
                await api.post('/api/auth/session/activity').set('Authorization',other).expect(204);
                await api.post('/api/auth/logout').set('Authorization',other).expect(204);
                await api.get(url).set('Authorization',other).expect(401);
                const old = 'Bearer '+(await login(currentPassword)).body.token;
                await api.get(url).set('Authorization',old).expect(200);
                const resident = role === 'Resident';
                await api.put(resident ? '/api/auth/profile/change-password/2' : '/api/auth/personnel/password')
                    .set('Authorization',old).send({currentPassword,newPassword:'too-short'}).expect(400);
                await api.put(resident ? '/api/auth/profile/change-password/2' : '/api/auth/personnel/password')
                    .set('Authorization',old).send({currentPassword,newPassword}).expect(resident ? 200 : 204);
                await api.get(url).set('Authorization',old).expect(401);
                await api.get(url).set('Authorization','Bearer '+(await login(newPassword)).body.token).expect(200);
            } finally { await update('unused'); }
        }
    });
    await t.test('registration OTP and lockouts persist across independent connections', async () => {
        const original = transporter.sendMail;
        const email = 'persist@example.invalid';
        const send = () => api.post('/api/auth/send-registration-otp').send({email});
        let otp;
        transporter.sendMail = async ({html}) => { otp=html.match(/>(\d{6})</)[1]; };
        try {
            await send().expect(200);
            const submitCode = code => api.post('/api/auth/register').send({email,otp:code,password:'long-test-phrase'});
            await Promise.all(Array.from({length:5},()=>submitCode('000000').expect(400)));
            await submitCode(otp).expect(400);
            await send().expect(200);
            await send().expect(200);
            await send().expect(429);
            await api.post('/api/auth/send-registration-otp/').send({email}).expect(429);
            const login = () => api.post('/api/auth/login').send({role:'Resident',identifier:email,password:'fixture'});
            for(let i=0;i<4;i++) await login().expect(400);
            await login().expect(429);
            await login().expect(429);
            const [rows] = await sql.query('SELECT state_json FROM auth_limits');
            assert.ok(rows.some(row=>JSON.parse(row.state_json).lock>Date.now()));
            assert.ok(rows.some(row=>JSON.parse(row.state_json).codeHash));
            await runtime.promise().end();
            runtime = mysql.createPool({ ...credentials,port });
            db.execute = runtime.execute.bind(runtime);
            db.query = runtime.query.bind(runtime);
            await login().expect(429);
            await send().expect(429);
            const register = () => api.post('/api/auth/register').send({
                email,otp,password:'sample local passphrase',firstName:'Example',lastName:'New',
                address:'Test',dateOfBirth:'1990-01-01',contactNumber:'000'
            });
            const responses = await Promise.all([register(),register()]);
            assert.deepEqual(responses.map(r=>r.status).sort(),[201,400]);
            await api.post('/api/admin/create-staff').set('Authorization',administrator)
                .send({username:'fixture',full_name:'Fixture',password:'short'}).expect(400);
            await api.put('/api/admin/staff/2/toggle-status').set('Authorization',administrator)
                .send({status:'Suspended'}).expect(404);
        } finally { transporter.sendMail = original; }
    });
    await t.test('setting changes and audit entries commit together', async () => {
        const settings = path => '/api/settings/' + path;
        const changeLimit = limit => api.put(settings('daily-limit')).set('Authorization',administrator).send({limit});
        const exception = limit => api.post(settings('date-limits')).set('Authorization',administrator).send({date:day,limit,reason:'Test'});
        await changeLimit(22).expect(200);
        await exception(6).expect(200);
        const [[entry]] = await sql.query('SELECT id FROM date_specific_limitstable WHERE specific_date=?',[day]);
        const remove = () => api.delete(settings('date-limits/'+entry.id)).set('Authorization',administrator);
        await sql.query("CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON audits_logstable FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test audit failure'");
        try {
            await changeLimit(30).expect(500);
            await exception(8).expect(500);
            await remove().expect(500);
            assert.equal((await api.get(settings('daily-limit')).set('Authorization',administrator)).body.limit,22);
            const [[saved]] = await sql.query('SELECT document_limit FROM date_specific_limitstable WHERE id=?',[entry.id]);
            assert.equal(saved.document_limit,6);
        } finally { await sql.query('DROP TRIGGER fixture_audit_failure'); }
        await remove().expect(200);
        const [[audit]] = await sql.query("SELECT COUNT(*) AS n FROM audits_logstable WHERE action_type='System Configuration'");
        assert.equal(audit.n,3);
    });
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
    assert.deepEqual((await readReceipt()).body, reprint);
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
            'SELECT request_id, resident_id, daily_sequence_no FROM document_requesttable JOIN queue_managementtable USING(request_id) WHERE pick_up_date=? ORDER BY resident_id',
            [date]
        );
        assert.deepEqual(tickets.map(ticket => [ticket.resident_id, ticket.daily_sequence_no]),
            residents.map((id, index) => [id, numbers[index]]));
        await put('reject/' + tickets[0].request_id,{reason:'Missing form'}).expect(200);
        await checkTicket(tickets[0].request_id, 'Rejected');
        const missed = tickets[1].request_id;
        await sql.query("UPDATE document_requesttable SET status='Ready for Pickup', pick_up_date='2000-01-01' WHERE request_id=?",[missed]);
        await put('no-show/' + missed,{}).expect(200);
        await checkTicket(missed, 'Cancelled');
    });
    await api.put('/api/admin/staff/1/toggle-status').set('Authorization',administrator).send({status:'Suspended'}).expect(200);
    await api.get('/api/staff/document-records').set('Authorization',staff).expect(401);
    await t.test('archiving accounts preserves history and captain changes are atomic', async () => {
        await api.put('/api/admin/accounts/archive').set('Authorization',administrator).send({id:2,account_type:'official'}).expect(400);
        await api.put('/api/admin/accounts/archive').set('Authorization',administrator).send({id:3,account_type:'resident'}).expect(200);
        await api.get('/api/auth/profile/3').set('Authorization',auth('Resident',3)).expect(401);
        const accounts = await api.get('/api/admin/accounts').set('Authorization',administrator).expect(200);
        assert.equal(accounts.body.some(a => a.account_type === 'resident' && a.id === 3), false);
        const [[preserved]] = await sql.query('SELECT status, or_number FROM document_requesttable WHERE request_id=?',[id]);
        assert.equal(preserved.status,'Released');
        assert.equal(preserved.or_number,'TEST-1');

        await api.put('/api/admin/staff/2/toggle-captain').set('Authorization',administrator).expect(200);
        await api.put('/api/admin/staff/999/toggle-captain').set('Authorization',administrator).expect(404);
        const [[captainAfterMissing]] = await sql.query('SELECT official_id FROM barangay_officialstable WHERE is_captain=1');
        assert.equal(captainAfterMissing.official_id,2);

        await api.put('/api/admin/staff/1/toggle-status').set('Authorization',administrator).send({status:'Active'}).expect(200);
        await api.get('/api/staff/document-records').set('Authorization',staff).expect(401);
        await sql.query("CREATE TRIGGER fixture_captain_audit_fail BEFORE INSERT ON audits_logstable FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Captain audit failure'");
        try {
            await api.put('/api/admin/staff/1/toggle-captain').set('Authorization',administrator).expect(500);
        } finally { await sql.query('DROP TRIGGER fixture_captain_audit_fail'); }
        const [[captainAfterRollback]] = await sql.query('SELECT official_id FROM barangay_officialstable WHERE is_captain=1');
        assert.equal(captainAfterRollback.official_id,2);

        const originalSendMail = transporter.sendMail.bind(transporter);
        transporter.sendMail = async () => { throw new Error('SMTP unavailable'); };
        try {
            await api.post('/api/auth/forgot-password').send({email:'2@example.invalid'}).expect(503);
        } finally { transporter.sendMail = originalSendMail; }
        const [[resetRows]] = await sql.query("SELECT COUNT(*) AS n FROM password_resettable WHERE email='2@example.invalid'");
        assert.equal(resetRows.n,0);
    });

    await t.test('audit actors use the correct account type even when numeric IDs overlap', async () => {
        await sql.query("UPDATE resident_profiletable SET middle_name='Marie' WHERE resident_id=1");
        const [[request]] = await sql.query('SELECT request_id FROM document_requesttable WHERE resident_id=1 LIMIT 1');
        await sql.query('INSERT INTO audits_logstable (user_id,action_type,details) VALUES ?', [[
            [0,'Document Requested',`Legacy (Request #${request.request_id})`],
            [99999,'Document Requested','Missing resident'],
            [99999,'Process Document','Missing official'],
            [0,'Password Reset Requested','Reset event']
        ]]);
        const { body } = await api.get('/api/admin/audit-logs').set('Authorization',administrator).expect(200);
        const actor = row => [row.user_name, row.user_role];
        const byAction = action => body.find(row => row.action_type === action);
        const byDetail = text => body.find(row => row.details.startsWith(text));
        assert.deepEqual(actor(byDetail('Legacy (')), ['Test Marie Resident','Resident']);
        assert.deepEqual(actor(byDetail('Missing resident')), ['Unverified','Resident']);
        assert.deepEqual(actor(byDetail('Missing official')), ['Unverified',null]);
        assert.deepEqual(actor(byDetail('Reset event')), ['System','System']);
        assert.deepEqual(actor(byAction('System Configuration')), ['admin','Admin']);
        assert.deepEqual(actor(byAction('Payment & OR Generated')), ['Test Cashier','Staff']);
        assert.ok(body.some(row => row.action_type === 'Document Requested' &&
            row.details.startsWith('Test Resident requested') && row.user_name === 'Test Marie Resident' && row.user_role === 'Resident'));
    });
    await t.test('receipt survives cashier removal and incomplete legacy payments stay unverified', async () => {
        const adminCopy = async () => (await api.get('/api/staff/receipt/'+id).set('Authorization',administrator).expect(200)).body;
        await api.put('/api/admin/accounts/archive').set('Authorization',administrator).send({id:1,account_type:'official'}).expect(200);
        assert.deepEqual(await adminCopy(),reprint);
        await sql.query('DELETE FROM barangay_officialstable WHERE official_id=1');
        assert.deepEqual(await adminCopy(),reprint);
        const logs = await api.get('/api/admin/audit-logs').set('Authorization',administrator).expect(200);
        assert.equal(logs.body.find(row => row.action_type === 'Payment & OR Generated').user_name, 'Test Cashier');
        await sql.query('DELETE FROM payment_receipts WHERE request_id=?',[id]);
        const connection = await sql.getConnection();
        try {
            assert.equal(await migratePayments(connection), 1);
            assert.equal(await migratePayments(connection), 0);
        } finally { connection.release(); }
        const legacy = await adminCopy();
        assert.equal(legacy.staff_name,null);
        assert.equal(legacy.amount_paid,'60.00');
        await sql.query("DELETE FROM audits_logstable WHERE action_type='Payment & OR Generated'");
        assert.deepEqual(await adminCopy(), legacy);
        await sql.query('DELETE FROM payment_receipts WHERE request_id=?',[id]);
        const missing = await adminCopy();
        assert.equal(missing.amount_paid,null);
        assert.equal(missing.payment_date,null);
        assert.equal(missing.staff_name,null);
    });
});
