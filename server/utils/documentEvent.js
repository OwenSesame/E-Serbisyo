import db from '../db.js';

// IDs in the personnel and resident tables overlap. The action identifies the actor class.
export async function documentEvent(user, event, details) {
    const action = (user?.role === 'Resident' ? 'Resident ' : '') + event;
    await db.promise().query('INSERT INTO audits_logstable (user_id,action_type,details) VALUES (?,?,?)',
        [user?.id ?? 0, action, details]);
}

export async function logRefusal(user,event,details) {
    try { await documentEvent(user,event,details); }
    catch (error) { console.error('Document refusal audit unavailable',error.code || error.name); }
}
