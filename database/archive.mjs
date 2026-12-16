import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, writeFile, stat, open, rename, unlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Writable } from 'node:stream';

const [mode, source, target, keyPath] = process.argv.slice(2);
if (!['seal','restore'].includes(mode) || !keyPath) throw Error('Use seal|restore input output keyfile');
const key = await readFile(keyPath);
if (key.length !== 32) throw Error('Invalid key');
const magic = Buffer.from('FORTUNE1');
async function decrypt(file, output) {
    const handle = await open(file, 'r');
    const header = Buffer.alloc(20), tag = Buffer.alloc(16);
    let size;
    try {
        size = (await handle.stat()).size;
        if (size <= 36) throw Error('Incomplete archive');
        await handle.read(header,0,20,0);
        await handle.read(tag,0,16,size-16);
    } finally { await handle.close(); }
    if (!header.subarray(0,8).equals(magic)) throw Error('Invalid format');
    const cipher = createDecipheriv('aes-256-gcm',key,header.subarray(8));
    cipher.setAuthTag(tag);
    await pipeline(createReadStream(file,{start:20,end:size-17}),cipher,output);
}
const temp = target + '.' + randomBytes(12).toString('hex') + '.partial';
try {
    if (await stat(target).catch(e => { if(e.code !== 'ENOENT') throw e; })) throw Error('Target exists');
    if (mode === 'seal') {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm',key,iv);
        const digest = createHash('sha256');
        await writeFile(temp,Buffer.concat([magic,iv]),{flag:'wx'});
        const input = createReadStream(source);
        input.on('data', chunk => digest.update(chunk));
        await pipeline(input,cipher,createWriteStream(temp,{flags:'a'}));
        await writeFile(temp,cipher.getAuthTag(),{flag:'a'});
        const check = createHash('sha256');
        await decrypt(temp,new Writable({write(chunk,enc,cb){check.update(chunk);cb();}}));
        if (!check.digest().equals(digest.digest())) throw Error('Archive verification failed');
    } else {
        // Authenticate before writing any decrypted output.
        await decrypt(source,new Writable({write(chunk,enc,cb){cb();}}));
        await decrypt(source,createWriteStream(temp,{flags:'wx'}));
    }
    await rename(temp,target);
} finally {
    await unlink(temp).catch(e => { if(e.code !== 'ENOENT') throw e; });
}
