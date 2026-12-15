import { randomBytes } from 'node:crypto';
import type { UserProvisioningMethod } from '@carlinacms/sveltekit/auth/user-provisioning';
import {
  inviteUser,
  listUsers,
  resetUserPassword,
  updateUserAccess,
  type ManagedUser,
  type UserManagementActor
} from '@carlinacms/sveltekit/server/user-admin-service';

type MaintenanceResult<T> =
  { ok: true; data: T } | { ok: false; message: string };

export type UserMaintenanceDependencies = {
  listUsers: typeof listUsers;
  inviteUser: typeof inviteUser;
  resetUserPassword: typeof resetUserPassword;
  updateUserAccess: typeof updateUserAccess;
  randomPassword(): string;
  readStdin(): Promise<string>;
  write(line: string): void;
};

const maintenanceActor: UserManagementActor = {
  userId: null,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'maintenance-cli'
};

const booleanFlags = new Set(['json', 'password-stdin']);
const valueFlags = new Set([
  'name',
  'role',
  'method',
  'reason',
  'until',
  'actor'
]);

type ParsedArguments = {
  command: string;
  positionals: string[];
  flags: Map<string, string | true>;
};

function parseArguments(arguments_: string[]): ParsedArguments {
  const values = [...arguments_];
  const command = values.shift() ?? '';
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) {
      positionals.push(value);
      continue;
    }
    const separator = value.indexOf('=');
    const key = value.slice(2, separator === -1 ? undefined : separator);
    if (!booleanFlags.has(key) && !valueFlags.has(key)) {
      throw new Error(`Unknown users flag --${key}.`);
    }
    if (flags.has(key)) {
      throw new Error(`Duplicate users flag --${key}.`);
    }
    if (booleanFlags.has(key)) {
      if (separator !== -1) {
        throw new Error(`--${key} does not accept a value.`);
      }
      flags.set(key, true);
      continue;
    }
    const next =
      separator === -1 ? values[index + 1] : value.slice(separator + 1);
    if (!next || (separator === -1 && next.startsWith('--'))) {
      throw new Error(`--${key} requires a value.`);
    }
    flags.set(key, next);
    if (separator === -1) index += 1;
  }
  return { command, positionals, flags };
}

function requireCommandFlags(
  flags: Map<string, string | true>,
  allowed: readonly string[]
) {
  const accepted = new Set(allowed);
  const unsupported = [...flags.keys()].find((key) => !accepted.has(key));
  if (unsupported)
    throw new Error(`--${unsupported} is not valid for this users command.`);
}

function helpText(): string {
  return `CarlinaCMS installation user maintenance

Usage:
  users list [--json]
  users invite <email> --name <name> [--role editor|publisher|admin]
    [--method email_link|temporary_password] [--actor <admin-email-or-id>]
    [--json]
  users reset-password <email-or-id> [--password-stdin]
    [--actor <admin-email-or-id>] [--json]
  users set-role <email-or-id> <editor|publisher|admin>
    [--actor <admin-email-or-id>] [--json]
  users suspend <email-or-id> [--reason <text>] [--until <rfc3339>]
    [--actor <admin-email-or-id>] [--json]
  users unsuspend <email-or-id> [--actor <admin-email-or-id>] [--json]

Password safety:
  reset-password generates a one-time temporary password unless
  --password-stdin is used. Passwords are never accepted as flags.`;
}

function normalizedEmail(value: string): string {
  return value.normalize('NFC').trim().toLowerCase();
}

function resolveUser(
  users: ManagedUser[],
  target: string
): ManagedUser | undefined {
  const email = normalizedEmail(target);
  return users.find((user) => user.id === target || user.email === email);
}

async function usersOrThrow(
  dependencies: UserMaintenanceDependencies
): Promise<ManagedUser[]> {
  const result = await dependencies.listUsers();
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

function actorFor(
  users: ManagedUser[],
  flags: Map<string, string | true>
): UserManagementActor {
  const requested = flags.get('actor');
  if (typeof requested !== 'string') return maintenanceActor;
  const actor = resolveUser(users, requested);
  if (
    !actor ||
    !actor.role
      .split(',')
      .map((role) => role.trim())
      .includes('admin') ||
    actor.banned
  ) {
    throw new Error('--actor must identify an active administrator.');
  }
  return {
    userId: actor.id,
    isAdmin: true,
    ipAddress: '127.0.0.1',
    surface: 'maintenance-cli'
  };
}

function printResult(
  dependencies: UserMaintenanceDependencies,
  json: boolean,
  value: Record<string, unknown>
) {
  dependencies.write(
    json ? JSON.stringify(value, null, 2) : String(value.message ?? 'Done.')
  );
}

function printableUser(user: ManagedUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.banned ? 'suspended' : 'active',
    setup: user.provisioning?.mustChangePassword
      ? 'temporary-password'
      : (user.provisioning?.method ?? 'not-recorded'),
    twoFactor: user.twoFactorEnabled,
    appPasswords: user.activeAppPasswords,
    updatedAt: user.updatedAt.toISOString()
  };
}

async function defaultReadStdin(): Promise<string> {
  let value = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) value += chunk;
  value = value.replace(/\r?\n$/, '');
  if (/[\r\n]/.test(value)) {
    throw new Error('--password-stdin accepts exactly one line.');
  }
  return value;
}

const defaultDependencies: UserMaintenanceDependencies = {
  listUsers,
  inviteUser,
  resetUserPassword,
  updateUserAccess,
  randomPassword: () => randomBytes(24).toString('base64url'),
  readStdin: defaultReadStdin,
  write: (line) => console.log(line)
};

async function mutationResult<T extends Record<string, unknown>>(
  promise: Promise<MaintenanceResult<T>>
): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

export async function runCmsUserMaintenanceCli(
  arguments_: string[],
  dependencies: UserMaintenanceDependencies = defaultDependencies
): Promise<void> {
  const { command, positionals, flags } = parseArguments(arguments_);
  const json = flags.get('json') === true;
  if (!command || command === 'help') {
    dependencies.write(helpText());
    return;
  }
  if (command === 'list') {
    requireCommandFlags(flags, ['json']);
    if (positionals.length > 0)
      throw new Error('users list accepts no positional arguments.');
    const rows = (await usersOrThrow(dependencies)).map(printableUser);
    if (json) {
      dependencies.write(JSON.stringify(rows, null, 2));
    } else if (rows.length === 0) {
      dependencies.write('No users found.');
    } else {
      dependencies.write(
        [
          'EMAIL\tROLE\tSTATUS\tSETUP\t2FA\tAPP PASSWORDS\tNAME',
          ...rows.map((row) =>
            [
              row.email,
              row.role,
              row.status,
              row.setup,
              row.twoFactor ? 'yes' : 'no',
              row.appPasswords,
              row.name
            ].join('\t')
          )
        ].join('\n')
      );
    }
    return;
  }
  if (command === 'invite') {
    requireCommandFlags(flags, ['json', 'name', 'role', 'method', 'actor']);
    if (positionals.length !== 1)
      throw new Error('users invite requires one email address.');
    const name = String(flags.get('name') ?? '')
      .normalize('NFC')
      .trim();
    const requestedRole = flags.get('role');
    if (
      requestedRole !== undefined &&
      requestedRole !== 'admin' &&
      requestedRole !== 'publisher' &&
      requestedRole !== 'editor'
    ) {
      throw new Error('--role must be editor, publisher or admin.');
    }
    const role =
      requestedRole === 'admin'
        ? 'admin'
        : requestedRole === 'publisher'
          ? 'publisher'
          : 'editor';
    const requestedMethod = flags.get('method') ?? 'temporary_password';
    if (
      requestedMethod !== 'email_link' &&
      requestedMethod !== 'temporary_password'
    ) {
      throw new Error('--method must be email_link or temporary_password.');
    }
    const users =
      typeof flags.get('actor') === 'string'
        ? await usersOrThrow(dependencies)
        : [];
    const data = await mutationResult(
      dependencies.inviteUser(
        {
          email: normalizedEmail(positionals[0]),
          name,
          role,
          provisioningMethod: requestedMethod as UserProvisioningMethod
        },
        actorFor(users, flags)
      )
    );
    const temporaryPassword =
      typeof data.temporaryPassword === 'string'
        ? data.temporaryPassword
        : undefined;
    printResult(dependencies, json, {
      ...data,
      message: temporaryPassword
        ? `${String(data.message ?? `Account created for ${normalizedEmail(positionals[0])}.`)}\nTemporary password (shown once): ${temporaryPassword}\nThe user must change it after signing in.`
        : data.message
    });
    return;
  }
  if (command === 'reset-password') {
    requireCommandFlags(flags, ['json', 'password-stdin', 'actor']);
    if (positionals.length !== 1)
      throw new Error(
        'users reset-password requires one email address or user ID.'
      );
    const users = await usersOrThrow(dependencies);
    const user = resolveUser(users, positionals[0]);
    if (!user) throw new Error('User not found.');
    const password =
      flags.get('password-stdin') === true
        ? await dependencies.readStdin()
        : dependencies.randomPassword();
    const data = await mutationResult(
      dependencies.resetUserPassword(
        user.id,
        { password },
        actorFor(users, flags)
      )
    );
    printResult(dependencies, json, {
      ...data,
      temporaryPassword: password,
      message: `Password reset for ${user.email}. All sessions and OAuth tokens were revoked.\nTemporary password (shown once): ${password}\nThe user must change it after signing in.`
    });
    return;
  }
  if (
    command === 'set-role' ||
    command === 'suspend' ||
    command === 'unsuspend'
  ) {
    requireCommandFlags(
      flags,
      command === 'set-role'
        ? ['json', 'actor']
        : command === 'suspend'
          ? ['json', 'reason', 'until', 'actor']
          : ['json', 'actor']
    );
    const requiredPositionals = command === 'set-role' ? 2 : 1;
    if (positionals.length !== requiredPositionals) {
      throw new Error(
        `users ${command} requires ${requiredPositionals === 1 ? 'one user' : 'a user and role'}.`
      );
    }
    const users = await usersOrThrow(dependencies);
    const user = resolveUser(users, positionals[0]);
    if (!user) throw new Error('User not found.');
    const input: Record<string, unknown> = {
      updatedAt: user.updatedAt.toISOString()
    };
    if (command === 'set-role') {
      if (
        positionals[1] !== 'admin' &&
        positionals[1] !== 'publisher' &&
        positionals[1] !== 'editor'
      ) {
        throw new Error('Role must be editor, publisher or admin.');
      }
      input.role = positionals[1];
    } else {
      input.banned = command === 'suspend';
      if (command === 'suspend') {
        input.banReason = flags.get('reason') ?? '';
        input.banExpires = flags.get('until') ?? null;
      }
    }
    const data = await mutationResult(
      dependencies.updateUserAccess(user.id, input, actorFor(users, flags))
    );
    printResult(dependencies, json, {
      ...data,
      message:
        command === 'set-role'
          ? `${user.email} now has the ${positionals[1]} role.`
          : command === 'suspend'
            ? `${user.email} suspended.`
            : `${user.email} restored.`
    });
    return;
  }
  throw new Error(`Unknown users command "${command}".\n\n${helpText()}`);
}
