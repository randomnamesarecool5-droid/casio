import { createHash } from 'node:crypto';
import { hashCode } from './auth.js';

export const groupProof = (id, password) =>
  createHash('sha256').update(id + password).digest('hex');

export const matchesGroupPassword = (secret, id, password, pepper) =>
  secret?.hash === hashCode(id + password, pepper) ||
  secret?.proof === groupProof(id, password);
