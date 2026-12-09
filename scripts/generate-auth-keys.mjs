// Generates the signing keys Convex Auth (v1) needs. Prints to stdout only; nothing is written to disk.
// Usage:  node scripts/generate-auth-keys.mjs
// Then:   npx convex env set JWT_PRIVATE_KEY -- "<value>"   and   npx convex env set JWKS -- '<value>'
import { exportJWK, exportPKCS8, generateKeyPair } from 'jose';

const keys = await generateKeyPair('RS256', { extractable: true });
const privateKey = await exportPKCS8(keys.privateKey);
const publicKey = await exportJWK(keys.publicKey);
const jwks = JSON.stringify({ keys: [{ use: 'sig', ...publicKey }] });

console.log(`JWT_PRIVATE_KEY="${privateKey.trimEnd().replace(/\n/g, ' ')}"`);
console.log(`JWKS=${jwks}`);
