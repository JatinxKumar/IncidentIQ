import crypto from 'crypto';

export function getAgentSecret(): string {
    if (!process.env.ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY required');
    return process.env.ENCRYPTION_KEY;
}

export function createAgentKey(repositoryId: string, userId: string): string {
    const payload = repositoryId + '.' + userId;
    const sig = crypto.createHmac('sha256', getAgentSecret()).update(payload).digest('hex');
    return 'iiq_' + Buffer.from(payload).toString('base64url') + '.' + sig;
}

export function verifyAgentKey(key: string): { repositoryId: string; userId: string } | null {
    if (!key || !key.startsWith('iiq_')) return null;
    const parts = key.slice(4).split('.');
    if (parts.length !== 2) return null;
    let payload = '';
    try {
        payload = Buffer.from(parts[0], 'base64url').toString('utf8');
    } catch {
        return null;
    }
    const idx = payload.indexOf('.');
    if (idx === -1) return null;
    const repositoryId = payload.slice(0, idx);
    const userId = payload.slice(idx + 1);
    if (!repositoryId || !userId) return null;
    const expected = crypto.createHmac('sha256', getAgentSecret()).update(payload).digest('hex');
    const a = Buffer.from(parts[1]);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return null;
    if (!crypto.timingSafeEqual(a, b)) return null;
    return { repositoryId, userId };
}
