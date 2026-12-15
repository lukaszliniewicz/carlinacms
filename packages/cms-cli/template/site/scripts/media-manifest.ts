export {};

type ParsedArguments =
  | { kind: 'help' }
  | { kind: 'invalid' }
  | {
      kind: 'manifest';
      manifestPath: string;
      root: string;
      apply: boolean;
      actorId?: string;
    }
  | { kind: 'status'; receiptPath: string };

const actorIdPattern = /^[A-Za-z0-9_-]{1,36}$/;

function parseArguments(arguments_: string[]): ParsedArguments {
  if (arguments_.length === 1 && arguments_[0] === '--help')
    return { kind: 'help' };

  const values = new Map<string, string | true>();
  for (let index = 0; index < arguments_.length; index += 1) {
    const flag = arguments_[index];
    if (
      !['--manifest', '--root', '--apply', '--status', '--actor-id'].includes(
        flag
      )
    )
      return { kind: 'invalid' };
    if (values.has(flag)) return { kind: 'invalid' };
    if (flag === '--apply') {
      values.set(flag, true);
      continue;
    }
    const value = arguments_[index + 1];
    if (!value || value.startsWith('--')) return { kind: 'invalid' };
    values.set(flag, value);
    index += 1;
  }

  const status = values.get('--status');
  if (typeof status === 'string') {
    if (values.size !== 1) return { kind: 'invalid' };
    return { kind: 'status', receiptPath: status };
  }

  const manifestPath = values.get('--manifest');
  const root = values.get('--root');
  const apply = values.get('--apply') === true;
  const actorId = values.get('--actor-id');
  if (
    typeof manifestPath !== 'string' ||
    typeof root !== 'string' ||
    (apply && (typeof actorId !== 'string' || !actorIdPattern.test(actorId))) ||
    (!apply && actorId !== undefined)
  ) {
    return { kind: 'invalid' };
  }
  return {
    kind: 'manifest',
    manifestPath,
    root,
    apply,
    ...(typeof actorId === 'string' ? { actorId } : {})
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function appliedReceiptIds(value: unknown): string[] | null {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.applied !== true ||
    !Array.isArray(value.items) ||
    value.items.length === 0 ||
    value.items.length > 500
  ) {
    return null;
  }
  const ids: string[] = [];
  for (const item of value.items) {
    if (
      !isRecord(item) ||
      typeof item.mediaId !== 'string' ||
      item.mediaId.length === 0 ||
      item.mediaId.length > 36 ||
      /\s/.test(item.mediaId) ||
      Array.from(item.mediaId).some((character) => {
        const point = character.codePointAt(0)!;
        return point < 32 || point === 127;
      })
    ) {
      return null;
    }
    ids.push(item.mediaId);
  }
  return [...new Set(ids)];
}

function writeJson(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

function help() {
  console.log(
    [
      'Usage:',
      '  media-manifest --manifest FILE --root DIR',
      '  media-manifest --manifest FILE --root DIR --apply --actor-id USER_ID',
      '  media-manifest --status RECEIPT_FILE',
      '',
      'Import mode previews by default. --apply imports assets and records the active administrator as creator.',
      'Status mode reads an applied JSON receipt and checks stored media readiness.'
    ].join('\n')
  );
}

async function readJsonFile(path: string): Promise<unknown> {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

async function run(arguments_: string[]) {
  const parsed = parseArguments(arguments_);
  if (parsed.kind === 'help') {
    help();
    return 0;
  }
  if (parsed.kind === 'invalid') {
    writeJson({ ok: false, errors: [{ code: 'invalid_arguments' }] });
    return 2;
  }

  let input: unknown;
  let mediaIds: string[] | undefined;
  try {
    input = await readJsonFile(
      parsed.kind === 'status' ? parsed.receiptPath : parsed.manifestPath
    );
    if (parsed.kind === 'status') {
      mediaIds = appliedReceiptIds(input) ?? undefined;
      if (!mediaIds?.length) {
        writeJson({ ok: false, errors: [{ code: 'invalid_applied_receipt' }] });
        return 1;
      }
    }
  } catch {
    writeJson({
      ok: false,
      errors: [
        {
          code:
            parsed.kind === 'status'
              ? 'receipt_unavailable'
              : 'manifest_unavailable'
        }
      ]
    });
    return 1;
  }

  let output: Record<string, unknown>;
  let exitCode: number;
  let closePool: (() => Promise<void>) | undefined;
  try {
    await import('dotenv/config');
    await import('../src/lib/site/application');
    const { pool } = await import('@carlinacms/sveltekit/server/db');
    closePool = async () => {
      await pool?.end();
    };
    if (parsed.kind === 'status') {
      const { readMediaBatchStatus } =
        await import('@carlinacms/sveltekit/server/media-manifest');
      const status = await readMediaBatchStatus(mediaIds ?? []);
      const importComplete =
        isRecord(input) && input.ok === true && input.partial === false;
      output = {
        ...status,
        ok: status.ok && importComplete,
        importComplete,
        errors: [
          ...status.errors,
          ...(!importComplete ? [{ code: 'import_incomplete' }] : [])
        ]
      };
      exitCode = status.ok && status.ready && importComplete ? 0 : 1;
    } else {
      const { importMediaManifest } =
        await import('@carlinacms/sveltekit/server/media-manifest');
      if (parsed.apply) {
        const { listUsers } =
          await import('@carlinacms/sveltekit/server/user-admin-service');
        const actors = await listUsers();
        if (!actors.ok) {
          output = {
            schemaVersion: 1,
            ok: false,
            applied: true,
            partial: false,
            items: [],
            errors: [{ code: 'actor_lookup_failed' }]
          };
        } else {
          const actor = actors.data.find((user) => user.id === parsed.actorId);
          const isAdministrator = Boolean(
            actor &&
            !actor.banned &&
            actor.role
              .split(',')
              .map((role) => role.trim())
              .includes('admin')
          );
          if (!actor || !isAdministrator) {
            output = {
              schemaVersion: 1,
              ok: false,
              applied: true,
              partial: false,
              items: [],
              errors: [{ code: 'actor_not_admin' }]
            };
          } else {
            output = {
              ...(await importMediaManifest(input, {
                root: parsed.root,
                actorId: actor.id,
                isAdmin: true,
                apply: true
              }))
            };
          }
        }
        exitCode = output.ok === true ? 0 : 1;
      } else {
        output = {
          ...(await importMediaManifest(input, {
            root: parsed.root,
            actorId: '',
            isAdmin: false
          }))
        };
        exitCode = output.ok === true ? 0 : 1;
      }
    }
  } catch {
    output = {
      ok: false,
      errors: [{ code: 'runtime_unavailable' }]
    };
    exitCode = 1;
  } finally {
    try {
      await closePool?.();
    } catch {
      exitCode = 1;
      const current = output!;
      current.ok = false;
      const errors = Array.isArray(current.errors) ? current.errors : [];
      current.errors = [...errors, { code: 'database_cleanup_failed' }];
      if (Object.hasOwn(current, 'ready')) current.ready = false;
    }
  }

  writeJson(output!);
  return exitCode;
}

process.exitCode = await run(process.argv.slice(2));
