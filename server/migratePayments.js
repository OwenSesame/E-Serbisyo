import 'dotenv/config';
import mysql from 'mysql2/promise';
import { migratePayments } from './utils/migratePayments.js';

const connection = await mysql.createConnection({
    host: process.env.DB_HOST, database: process.env.DB_NAME,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD
});
try {
    console.log('Historical payments preserved:', await migratePayments(connection));
} finally {
    await connection.end();
}
