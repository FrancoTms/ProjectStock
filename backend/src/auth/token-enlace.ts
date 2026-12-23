import { createHash, randomBytes } from 'node:crypto';

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

// Token para los enlaces que se mandan por correo. En la base va solo el hash.
export const crearToken = () => {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
};
