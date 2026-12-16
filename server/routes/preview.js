import express from 'express';
import path from 'node:path';
import { lstat, readFile } from 'node:fs/promises';
import sharp from 'sharp';
import db from '../db.js';
import { verifyToken } from '../middleware/authMiddleware.js';
import { documentEvent, logRefusal } from '../utils/documentEvent.js';
import { reviewPdf, InvalidPdf } from '../utils/reviewPdf.js';

const router = express.Router();
router.use(verifyToken);

const columns = new Map([
    ['id','p.id_proof_image'],
    ['requirement','r.requirement_file'],
    ['authorization','r.authorization_proof']
]);

// A client can name a record and slot, never a filesystem path.
async function linkedFile(scope, id, kind) {
    const column = columns.get(kind);
    const sql = scope === 'registration'
        ? "SELECT id_proof_image AS file FROM resident_profiletable WHERE resident_id=? AND account_status='Pending'"
        : "SELECT " + column + " AS file FROM document_requesttable r JOIN resident_profiletable p USING(resident_id) WHERE r.request_id=? AND r.status='Pending'";
    const [[row]] = await db.promise().query(sql,[id]);
    return row?.file;
}

router.get('/:scope/:id/:kind', async (req,res) => {
    const {scope,id,kind} = req.params;
    if (!/^[1-9]\d{0,9}$/.test(id) || !columns.has(kind) ||
        !(scope === 'request' || (scope === 'registration' && kind === 'id'))) return res.sendStatus(404);
    const context = scope + ' #' + id + ' (' + kind + ')';
    async function refuse(status, reason) {
        await logRefusal(req.user,'Preview Denied',context + ' - ' + reason);
        return res.status(status).json({error: status === 422 ? 'This file cannot be previewed safely.' : 'Document unavailable.'});
    }
    const permitted = async () => {
        if (req.user.role === 'Admin') return true;
        if (scope !== 'request' || req.user.role !== 'Staff' || !req.user.canReview) return false;
        const [[row]] = await db.promise().query(
            "SELECT can_review FROM barangay_officialstable WHERE official_id=? AND role='Staff' AND account_status='Active'",[req.user.id]);
        return !!row?.can_review;
    };
    if (!await permitted()) return refuse(403,'permission required');
    const file = await linkedFile(scope,id,kind);
    if (!file) return refuse(404,'no pending link');
    const relative = file.replaceAll('\\','/');
    if (!/^uploads\/[^/:]+\.(jpe?g|png|pdf)$/i.test(relative)) return refuse(404,'invalid reference');
    const location = path.resolve(relative);
    const pdf = /\.pdf$/i.test(relative);
    let preview;
    try {
        const info = await lstat(location);
        if (!info.isFile() || info.size > 5242880) return refuse(422,'unsupported file');
        const bytes = await readFile(location);
        if (pdf) preview = await reviewPdf(bytes);
        else {
            const image = sharp(bytes,{limitInputPixels:64000000,failOn:'warning'});
            const { format } = await image.metadata();
            if (!['png','jpeg'].includes(format)) return refuse(422,'unsupported image');
            preview = await image.rotate().resize({width:2000,withoutEnlargement:true}).jpeg({quality:90}).toBuffer();
        }
    } catch (error) {
        if (error.status === 503) throw error;
        if (error.code === 'ENOENT') return refuse(404,'missing file');
        if (error instanceof InvalidPdf || !pdf) return refuse(422,'unreadable file');
        throw error;
    }
    // Rendering can take time. Check the current review state again before release.
    if (!await permitted() || file !== await linkedFile(scope,id,kind)) return refuse(403,'review changed');
    await documentEvent(req.user,'Document Preview',context);
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.set('Content-Disposition',pdf ? 'inline; filename="preview.pdf"' : 'inline; filename="preview.jpg"');
    res.type(pdf ? 'application/pdf' : 'image/jpeg').send(preview);
});

export default router;
