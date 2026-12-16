import nodemailer from 'nodemailer';

import dotenv from 'dotenv';
dotenv.config();

// Create a reusable transporter
let transporterInstance = null;

if (process.env.NODE_ENV === 'test') {
    transporterInstance = nodemailer.createTransport({ jsonTransport: true });
} else if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const port = Number(process.env.SMTP_PORT || 587);
    console.log('Using SMTP server from .env:', process.env.SMTP_HOST, 'for user:', process.env.SMTP_USER);
    transporterInstance = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        }
    });
} else if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    console.log('Using real SMTP credentials from .env for user:', process.env.EMAIL_USER);
    transporterInstance = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS
        }
    });
} else {
    console.log('Missing real credentials. USER:', process.env.EMAIL_USER, 'PASS:', process.env.EMAIL_PASS ? '***' : 'missing');
    nodemailer.createTestAccount((err, account) => {
        if (err) {
            console.error('Failed to create a testing account. ' + err.message);
            return;
        }

        console.log('Ethereal Email Test Account Created!');
        console.log('SMTP Configured automatically. Emails sent will generate a preview URL in the console.');

        transporterInstance = nodemailer.createTransport({
            host: account.smtp.host,
            port: account.smtp.port,
            secure: account.smtp.secure,
            auth: {
                user: account.user,
                pass: account.pass
            }
        });
    });
}

const transporter = {
    sendMail(options, callback) {
        const delivery = transporterInstance
            ? transporterInstance.sendMail(options)
            : Promise.reject(new Error('Mailer not ready.'));
        if (callback) return delivery.then(info => callback(null, info), err => callback(err));
        return delivery;
    }
};

export const sendNotificationEmail = async (toEmail, subject, text) => {
    return transporter.sendMail({
        from: process.env.EMAIL_FROM || '"Barangay Fortune E-Serbisyo" <no-reply@barangayfortune.gov.ph>',
        to: toEmail,
        subject: subject,
        text: text
    }).catch(err => console.error('Notification delivery failed:', err.message));
};

export default transporter;
