import db from '../db.js';
import { createHmac } from 'node:crypto';

// Lock just one identity. No address, code or password is stored in plain text.
export async function mutate(key, operation) {
    const id = createHmac('sha256', process.env.JWT_SECRET).update('limits:' + key).digest('hex');
    const conn = await db.promise().getConnection();
    try {
        await conn.beginTransaction();
        await conn.query("INSERT INTO auth_limits VALUES (?, '{}', 0) ON DUPLICATE KEY UPDATE key_hash=key_hash",[id]);
        const [[row]] = await conn.query('SELECT state_json,expires_ms FROM auth_limits WHERE key_hash=? FOR UPDATE',[id]);
        const now = Date.now();
        const state = Number(row.expires_ms) > now ? JSON.parse(row.state_json) : {};
        const result = await operation(state, now);
        if (state.until > now) {
            await conn.query('UPDATE auth_limits SET state_json=?, expires_ms=? WHERE key_hash=?',[JSON.stringify(state),state.until,id]);
        } else {
            await conn.query('DELETE FROM auth_limits WHERE key_hash=?',[id]);
        }
        await conn.commit();
        return result;
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally { conn.release(); }
}

export function emailLimit(limit) {
    return async (req,res,next) => {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (!email || email.length > 254) return res.status(400).json({error:'Enter a valid email address.'});
        const allowed = await mutate(req.route.path + ':' + email, (state,now) => {
            state.until ??= now + 900000;
            state.count = (state.count || 0) + 1;
            return state.count <= limit;
        });
        if (!allowed) return res.status(429).json({error:'Too many requests. Please wait 15 minutes before retrying.'});
        next();
    };
}

export async function verifyLogin(key, check) {
    return mutate('login:' + key, async (state, now) => {
        if (state.lock > now) return {wait:Math.ceil((state.lock-now)/1000)};
        if (await check()) {
            state.until = 0;
            return {valid:true};
        }
        state.count = (state.count || 0) + 1;
        state.until = now + 7200000;
        if (state.count % 5) return {valid:false};
        const wait = [60,300,900,1800,3600][Math.min(state.count / 5 - 1,4)];
        state.lock = now + wait * 1000;
        return {wait};
    });
}

export async function clearExpired() {
    const pool = db.promise();
    await pool.query('DELETE FROM auth_sessions WHERE expires_at <= NOW(3) OR last_activity <= NOW(3) - INTERVAL 15 MINUTE LIMIT 1000');
    await pool.query('DELETE FROM auth_limits WHERE expires_ms <= ? LIMIT 1000',[Date.now()]);
}
