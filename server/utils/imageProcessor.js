import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';

export function uploads(pdf = false) {
    return multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 5 * 1024 * 1024, files: pdf ? 2 : 1, fields: 20, fieldSize: 16384 },
        fileFilter(req, file, cb) {
            const ext = path.extname(file.originalname).toLowerCase();
            const mime = new Map([['.jpg','image/jpeg'],['.jpeg','image/jpeg'],['.png','image/png']]);
            if (pdf) mime.set('.pdf','application/pdf');
            if (mime.get(ext) !== file.mimetype) return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE'));
            cb(null,true);
        }
    });
}

export async function processIDPhoto(file) {
    const pdf = file.mimetype === 'application/pdf';
    let data = file.buffer;
    try {
        if (pdf) {
            const head = data.subarray(0, 12).toString('latin1');
            const tail = data.subarray(-2048).toString('latin1');
            if (!/^%PDF-[12]\.\d/.test(head) || !/startxref\s+\d+\s+%%EOF\s*$/.test(tail)) throw new Error();
        } else {
            const image = sharp(data, { limitInputPixels: 64000000, failOn: 'warning' });
            const { format } = await image.metadata();
            if ('image/' + format !== file.mimetype) throw new Error();
            data = await image.rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
        }
    } catch {
        throw new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname);
    }
    await mkdir('uploads', { recursive: true });
    const filename = 'uploads/' + randomUUID() + (pdf ? '.pdf' : '.jpg');
    await writeFile(filename, data, { flag: 'wx' });
    return filename;
}
