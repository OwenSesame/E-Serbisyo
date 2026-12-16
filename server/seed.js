import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';

if (!process.stdout.isTTY) throw new Error('Run interactively so credentials are not logged.');
const connection = await mysql.createConnection({
    host: process.env.DB_HOST, database: process.env.DB_NAME,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD
});
try {
    const password = randomBytes(18).toString('base64url');
    const [result] = await connection.execute(
        `INSERT INTO barangay_officialstable (username,full_name,password_hash,role)
         SELECT 'admin1','Administrator',?,'Admin' FROM DUAL
         WHERE NOT EXISTS (SELECT 1 FROM barangay_officialstable)`,
        [await bcrypt.hash(password, 12)]
    );
    if (!result.affectedRows) throw new Error('Only for empty installations.');
    console.log('Admin login: admin1\nOne-time display of password:', password);
} finally {
    await connection.end();
}
