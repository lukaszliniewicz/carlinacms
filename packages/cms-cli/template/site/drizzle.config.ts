import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const databaseUrl = process.env.DATABASE_URL?.trim();
// `generate` only reads the schema and snapshots it, so it works without a
// database. Every command that connects must name one explicitly; there is
// no built-in fallback credential.
const connectingCommands = new Set(['migrate', 'push', 'pull', 'studio']);
const command = process.argv
  .slice(2)
  .find((argument) => connectingCommands.has(argument));
if (!databaseUrl && command) {
  throw new Error(
    'DATABASE_URL is not set. Set it in the environment or in .env (copy .env.example) before running a drizzle-kit command that connects to a database.'
  );
}

export default defineConfig({
  dialect: 'mysql',
  schema: './src/lib/site/server/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: databaseUrl ?? ''
  },
  strict: true,
  verbose: true
});
