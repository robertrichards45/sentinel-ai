// Shared Apple Developer account: strictly read-only inventory. Never revoke or classify certificates as throwaway.
// Per AGENTS.md: do not use certificate type, name, age, creator, or an ephemeral runner as evidence that a cert is unused.
import { createSign, createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY_PATH: keyPath } = process.env;
if (!kid || !iss || !keyPath) { console.log('ASC key not set; skipping read-only certificate inventory.'); process.exit(0); }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: 'ES256', kid, typ: 'JWT' }), body = b64({ iss, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' });
const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: createPrivateKey(readFileSync(keyPath)), dsaEncoding: 'ieee-p1363' }).toString('base64url');
const auth = { Authorization: `Bearer ${head}.${body}.${sig}` };

const res = await fetch('https://api.appstoreconnect.apple.com/v1/certificates?limit=200&fields[certificates]=name,displayName,certificateType,expirationDate', { headers: auth });
if (!res.ok) { console.log(`Could not list certificates (${res.status}); skipping inventory.`); process.exit(0); }
const certs = (await res.json()).data ?? [];
const dev = (c) => /DEVELOPMENT/.test(c.attributes.certificateType ?? '');
console.log(`Certificates (read-only): ${certs.length} total, ${certs.filter(dev).length} development.`);
for (const c of certs) console.log(`  - ${c.attributes.certificateType} · ${c.attributes.displayName ?? c.attributes.name} · expires ${String(c.attributes.expirationDate).slice(0, 10)}`);

console.log('Read-only inventory complete. No certificates changed. Any revocation requires fresh explicit owner approval and cross-app impact audit.');
