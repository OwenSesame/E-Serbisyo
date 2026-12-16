import db from '../db.js';

// Hold a database-scoped lock on the same connection as the transaction.
// Release only after commit so another worker sees the committed capacity and sequence.
export async function serializedTransaction(operation, work) {
    const connection = await db.promise().getConnection();
    const key = 'CONCAT(LEFT(SHA2(DATABASE(),256),32), ?)';
    let locked = false;
    let reusable = true;
    try {
        const [[row]] = await connection.query('SELECT GET_LOCK(' + key + ', 8) AS acquired', [operation]);
        locked = row.acquired === 1;
        if (!locked) throw Object.assign(new Error('The system is busy. Please try again.'), { status: 503 });
        await connection.beginTransaction();
        try {
            const result = await work(connection);
            await connection.commit();
            return result;
        } catch (err) {
            try { await connection.rollback(); } catch { reusable = false; }
            throw err;
        }
    } finally {
        if (locked && reusable) {
            try { await connection.query('SELECT RELEASE_LOCK(' + key + ')', [operation]); }
            catch { reusable = false; }
        }
        if (reusable) connection.release();
        else connection.destroy();
    }
}
