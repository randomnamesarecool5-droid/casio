import { randomInt, createHmac } from 'node:crypto';
export const LIMIT = 5, LOCK_MS = 15 * 60000;
export const newCode = () => String(randomInt(0, 1e9)).padStart(9, '0');
export const hashCode = (code, pepper) => createHmac('sha256', pepper).update(code).digest('hex');
export const cleanName = n => { const s = String(n ?? '').trim().toLowerCase(); return /^[a-z0-9_]{3,20}$/.test(s) ? s : null; };
/** Returns { ok, state } for one login attempt. state must be saved even on failure. */
export function attempt(state, matches, now) {
  if (state.lockedUntil > now) return { ok: false, state };
  if (matches) return { ok: true, state: { fails: 0, lockedUntil: 0 } };
  const fails = (state.fails ?? 0) + 1;
  return { ok: false, state: fails >= LIMIT ? { fails: 0, lockedUntil: now + LOCK_MS } : { fails, lockedUntil: 0 } };
}
