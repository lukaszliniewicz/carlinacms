import 'dotenv/config';
import '../src/lib/site/application';
import { randomBytes } from 'node:crypto';
import { auth } from '../src/lib/site/server/auth';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import { userProvisioning } from '@carlinacms/sveltekit/server/db/schema/core';

const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required.');
}
if (!email || !name) {
  throw new Error(
    'Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_NAME. No fixed or default administrator is created.'
  );
}
const suppliedPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
const generatedPassword =
  suppliedPassword === undefined || suppliedPassword.trim().length === 0;
const password = generatedPassword
  ? randomBytes(24).toString('base64url')
  : suppliedPassword;
const created = await (auth.api as any).createUser({
  body: {
    email,
    name,
    password,
    role: 'admin'
  }
});
if (!db || !created.user?.id) {
  throw new Error(
    'The administrator was created without a persistent user record.'
  );
}
await db
  .insert(userProvisioning)
  .values({
    userId: created.user.id,
    method: 'temporary_password',
    mustChangePassword: true
  })
  .onDuplicateKeyUpdate({
    set: {
      method: 'temporary_password',
      mustChangePassword: true,
      passwordChangedAt: null,
      updatedAt: new Date()
    }
  });
console.log(`Created administrator ${created.user?.email ?? email}.`);
if (generatedPassword) {
  console.log(
    `One-time generated password: ${password}\nSign in and change this password. TOTP can be enabled after sign-in.`
  );
}
await pool?.end();
