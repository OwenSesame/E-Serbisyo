import { Worker } from 'node:worker_threads';

let active = 0;
export class InvalidPdf extends Error {}
export async function reviewPdf(data) {
    if (data.length > 5242880 || !/^%PDF-[12]\.\d/.test(data.subarray(0,12).toString('latin1')) ||
        !/startxref\s+\d+\s+%%EOF\s*$/.test(data.subarray(-2048).toString('latin1'))) throw new InvalidPdf();
    if (active >= 2) throw Object.assign(new Error('Preview busy'), {status:503});
    const worker = new Worker(new URL('./pdfWorker.js',import.meta.url), {
        workerData: new Uint8Array(data), execArgv: [], stdout:true, stderr:true,
        resourceLimits:{maxOldGenerationSizeMb:192}
    });
    active++;
    let timer;
    try {
        return await new Promise((resolve,reject) => {
            timer = setTimeout(() => reject(new InvalidPdf()),20000);
            worker.once('message', bytes => bytes ? resolve(Buffer.from(bytes)) : reject(new InvalidPdf()));
            worker.once('error', () => reject(Object.assign(new Error('Preview unavailable'),{status:503})));
            worker.once('exit', () => reject(new InvalidPdf()));
        });
    } finally {
        clearTimeout(timer);
        active--;
        await worker.terminate();
    }
}
