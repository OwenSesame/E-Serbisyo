export const passwordHint = 'Use at least 12 characters and at most 72 UTF-8 bytes. Avoid common or repeated passwords.';

export function validPassword(text) {
    if (typeof text !== 'string' || [...text.trim()].length < 12 || Buffer.byteLength(text) > 72) return false;
    const compact = text.toLowerCase().replace(/[^a-z0-9]/g,'');
    return !/^(.{1,6})\1+$/u.test(text.trim()) &&
        !/^(password|qwerty|admin|letmein|barangayfortune|1234567890|abcdefghijk)[0-9]*$/.test(compact);
}
