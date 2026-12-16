import { PDFDocument } from 'pdf-lib';
import { reviewPdf, InvalidPdf } from '../utils/reviewPdf.js';

it('rejects unreadable data even when it has PDF boundary markers', async () => {
    const unreadable = Buffer.from('%PDF-1.7\nMissing document\nstartxref\n1\n%%EOF');
    await expect(reviewPdf(unreadable)).rejects.toBeInstanceOf(InvalidPdf);
},15000);

it('rejects a PDF over the review page limit', async () => {
    const doc = await PDFDocument.create();
    for(let i=0;i<26;i++) doc.addPage();
    await expect(reviewPdf(Buffer.from(await doc.save()))).rejects.toBeInstanceOf(InvalidPdf);
},15000);
