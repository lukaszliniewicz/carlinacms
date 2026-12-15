import { createHash } from 'node:crypto';

/**
 * @typedef {import('mysql2/promise').RowDataPacket & {
 *   id: string,
 *   owner: string,
 *   packageVersion: string,
 *   checksum: string
 * }} AppliedMigrationRecordRow
 */

function truthyDatabaseValue(value) {
  return value === true || value === 1 || value === '1';
}

const maxValidationPacketNodes = 512;
const maxValidationPacketDepth = 16;
const maxValidationResultColumns = 64;

function validationBoolean(value) {
  if (value === true || value === 1 || value === '1') return true;
  if (value === false || value === 0 || value === '0') return false;
  return undefined;
}

function validationFailure(context, detail) {
  return {
    ok: false,
    message: `${context.migrationId} ${context.stage} ${detail}.`
  };
}

function isDiagnosticScalar(value) {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  );
}

/**
 * mysql2 returns a mixture of OK packets and nested row sets for trusted
 * multi-statement validation artifacts. Extract only explicit contract rows,
 * with finite traversal limits, then require precisely one typed result.
 */
function normalizeValidationResult(payload, context) {
  const candidates = [];
  let visited = 0;
  let malformed = false;

  const visit = (value, depth) => {
    if (malformed) return;
    visited += 1;
    if (
      visited > maxValidationPacketNodes ||
      depth > maxValidationPacketDepth
    ) {
      malformed = true;
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (
      value &&
      typeof value === 'object' &&
      Object.prototype.hasOwnProperty.call(value, 'ok')
    ) {
      candidates.push(value);
    }
  };

  visit(payload, 0);
  if (malformed) {
    return validationFailure(
      context,
      'returned an invalid validation result structure'
    );
  }
  if (candidates.length === 0) {
    return validationFailure(context, 'did not return an "ok" result');
  }
  if (candidates.length !== 1) {
    return validationFailure(context, 'returned an ambiguous "ok" result');
  }

  const [row] = candidates;
  const ok = validationBoolean(row.ok);
  const keys = Object.keys(row).sort();
  const diagnosticKeys = keys.filter(
    (key) => key !== 'message' && key !== 'ok'
  );
  if (
    ok === undefined ||
    keys.length > maxValidationResultColumns ||
    !Object.prototype.hasOwnProperty.call(row, 'message') ||
    typeof row.message !== 'string' ||
    !row.message.trim() ||
    diagnosticKeys.some((key) => !isDiagnosticScalar(row[key]))
  ) {
    return validationFailure(context, 'returned a malformed "ok" result');
  }
  return ok ? { ok: true } : { ok: false, message: row.message };
}

export async function createMysqlMigrationAdapter(databaseUrl) {
  if (!databaseUrl?.trim()) {
    throw new Error('The configured database URL is empty.');
  }
  const { default: mysql } = await import('mysql2/promise');
  const connection = await mysql.createConnection({
    uri: databaseUrl,
    // Migration artifacts are immutable, checksummed package resources.
    // Apply/rollback files can contain several statements, and validation
    // files can intentionally return several result sets.
    multipleStatements: true
  });

  return {
    async databaseFingerprint() {
      const [[identity]] = await connection.query(
        'SELECT DATABASE() AS databaseName, @@hostname AS hostname, @@port AS port'
      );
      return createHash('sha256')
        .update(
          JSON.stringify({
            databaseName: identity.databaseName,
            hostname: identity.hostname,
            port: Number(identity.port)
          })
        )
        .digest('hex');
    },

    async acquireLock() {
      const [[row]] = await connection.execute(
        'SELECT GET_LOCK(?, 30) AS acquired',
        ['carlinacms-package-migrations']
      );
      if (!truthyDatabaseValue(row.acquired)) {
        throw new Error(
          'Could not acquire the CarlinaCMS package-migration advisory lock.'
        );
      }
      return async () => {
        await connection.execute('SELECT RELEASE_LOCK(?)', [
          'carlinacms-package-migrations'
        ]);
      };
    },

    /** @returns {Promise<AppliedMigrationRecordRow[]>} */
    async listApplied() {
      const [rows] = await connection.query(
        `SELECT
          id,
          owner,
          package_version AS packageVersion,
          checksum
        FROM carlinacms_migrations
        ORDER BY id`
      );
      // This fixed SELECT reads the non-null columns in the applied migration ledger.
      return /** @type {AppliedMigrationRecordRow[]} */ (rows);
    },

    async validate(sql, context) {
      const [payload] = await connection.query(sql);
      return normalizeValidationResult(payload, context);
    },

    async execute(sql) {
      await connection.query(sql);
    },

    async recordApplied(record) {
      await connection.execute(
        `INSERT INTO carlinacms_migrations (
          id,
          owner,
          package_version,
          checksum,
          execution_ms
        ) VALUES (?, ?, ?, ?, ?)`,
        [
          record.id,
          record.owner,
          record.packageVersion,
          record.checksum,
          record.executionMs
        ]
      );
    },

    async removeApplied(id) {
      const [result] = await connection.execute(
        'DELETE FROM carlinacms_migrations WHERE id = ?',
        [id]
      );
      if (result.affectedRows !== 1) {
        throw new Error(`Ledger entry ${id} was not removed exactly once.`);
      }
    },

    async close() {
      await connection.end();
    }
  };
}
