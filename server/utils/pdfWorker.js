import { parentPort, workerData } from 'node:worker_threads';
import { PDFiumLibrary } from '@hyzyla/pdfium';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

// Original bytes are never embedded in the review copy.
async function render(bytes) {
    const parsed = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    const count = parsed.getPageCount();
    if (parsed.isEncrypted || count < 1 || count > 25) throw Error('Invalid document');
    const library = await PDFiumLibrary.init();
    let source;
    try {
        source = await library.loadDocument(bytes);
        if (source.getPageCount() !== count) throw Error('Invalid pages');
        const preview = await PDFDocument.create();
        for (const page of source.pages()) {
            try {
                const {originalWidth:w, originalHeight:h} = page.getOriginalSize();
                if (!(Math.min(w,h) >= 1 && Math.max(w,h) <= 14400)) throw Error('Invalid size');
                const image = await page.render({
                    scale: Math.min(2.5, 2000 / Math.max(w,h)),
                    colorSpace: 'RGBA', renderFormFields: true,
                    render: ({data,width,height}) => sharp(data,{raw:{width,height,channels:4}})
                        .jpeg({quality:88}).toBuffer()
                });
                const jpg = await preview.embedJpg(image.data);
                preview.addPage([w,h]).drawImage(jpg,{x:0,y:0,width:w,height:h});
            } finally { page.close(); }
        }
        return preview.save();
    } finally {
        source?.destroy();
        library.destroy();
    }
}

try {
    const output = await render(workerData);
    parentPort.postMessage(output,[output.buffer]);
} catch {
    parentPort.postMessage(null);
}
