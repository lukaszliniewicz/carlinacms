import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  configuredUserProvisioningMethod,
  isUserProvisioningMethod
} from '@carlinacms/sveltekit/auth/user-provisioning';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  invitations,
  userProvisioning
} from '@carlinacms/sveltekit/server/db/schema/core';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import {
  listUsers,
  updateUserAccess
} from '@carlinacms/sveltekit/server/user-admin-service';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

type CmsAuth = {
  api: {
    createUser(input: unknown): Promise<any>;
    requestPasswordReset(input: unknown): Promise<any>;
    removeUser(input: unknown): Promise<any>;
  };
};

const defaultProvisioningMethod = () =>
  configuredUserProvisioningMethod(
    process.env.DEFAULT_USER_PROVISIONING_METHOD
  );

export async function loadAdminUsers(event: { locals: App.Locals }) {
  requireAdmin(event.locals);
  const result = await listUsers();
  return {
    siteName: getConfiguredSiteDefinition().name,
    users: result.ok ? result.data : [],
    invitations: db
      ? await db.select().from(invitations).orderBy(desc(invitations.createdAt))
      : [],
    defaultProvisioningMethod: defaultProvisioningMethod()
  };
}

export async function loadOperationAdminUsers(
  event: {
    locals: App.Locals;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
  const access = requireAdmin(event.locals);
  const result = await registry.invoke<any>(
    'user.list',
    {},
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  return {
    siteName: getConfiguredSiteDefinition().name,
    users: result.ok ? result.data : [],
    invitations: db
      ? await db.select().from(invitations).orderBy(desc(invitations.createdAt))
      : [],
    defaultProvisioningMethod: defaultProvisioningMethod(),
    error: result.ok ? undefined : result.message
  };
}

export function createOperationAdminUserActions(
  registry: ServerOperationRegistry
) {
  const context = (event: { locals: App.Locals; getClientAddress(): string }) =>
    operationContextFromEditor(
      requireAdmin(event.locals),
      event.getClientAddress(),
      'admin'
    );
  return {
    invite: async (event: {
      locals: App.Locals;
      request: Request;
      getClientAddress(): string;
    }) => {
      const data = await event.request.formData();
      const values = {
        email: String(data.get('email') ?? '')
          .trim()
          .toLowerCase(),
        name: String(data.get('name') ?? '')
          .normalize('NFC')
          .trim(),
        role:
          data.get('role') === 'admin'
            ? ('admin' as const)
            : data.get('role') === 'publisher'
              ? ('publisher' as const)
              : ('editor' as const),
        provisioningMethod: String(
          data.get('provisioningMethod') ?? defaultProvisioningMethod()
        )
      };
      if (!isUserProvisioningMethod(values.provisioningMethod)) {
        return fail(400, {
          success: false,
          message: 'Choose a valid account setup method.',
          code: 'users.invalid_setup_method',
          values
        });
      }
      const result = await registry.invoke<any>(
        'user.invite',
        {
          ...values,
          provisioningMethod: values.provisioningMethod
        },
        context(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...(result.code ? { code: result.code } : {}),
          ...(result.params ? { params: result.params } : {}),
          values
        });
      }
      return {
        success: true,
        message: result.data.message,
        ...(result.code ? { code: result.code } : {}),
        ...(result.params ? { params: result.params } : {}),
        provisioningMethod: result.data.provisioningMethod,
        createdEmail: result.data.email,
        temporaryPassword: result.data.temporaryPassword,
        values: undefined
      };
    },
    updateAccess: async (event: {
      locals: App.Locals;
      request: Request;
      getClientAddress(): string;
    }) => {
      const data = await event.request.formData();
      const result = await registry.invoke<any>(
        'user.update',
        {
          userId: String(data.get('id') ?? ''),
          input: {
            updatedAt: String(data.get('updatedAt') ?? ''),
            role:
              data.get('role') === 'admin'
                ? 'admin'
                : data.get('role') === 'publisher'
                  ? 'publisher'
                  : 'editor',
            banned: data.get('banned') === 'true',
            banReason: String(data.get('banReason') ?? '')
          }
        },
        context(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...(result.code ? { code: result.code } : {}),
          ...(result.params ? { params: result.params } : {})
        });
      }
      return {
        success: true,
        message: `${result.data.name} access updated.`,
        code: 'users.access_updated',
        params: { label: result.data.name }
      };
    }
  };
}

export function createAdminUserActions(auth: CmsAuth) {
  return {
    invite: async (event: { locals: App.Locals; request: Request }) => {
      const access = requireAdmin(event.locals);
      if (!db) {
        return fail(503, {
          success: false,
          message: 'Database unavailable.',
          code: 'users.database_not_configured',
          values: undefined
        });
      }

      const data = await event.request.formData();
      const email = String(data.get('email') ?? '')
        .trim()
        .toLowerCase();
      const name = String(data.get('name') ?? '')
        .normalize('NFC')
        .trim();
      const role =
        data.get('role') === 'admin'
          ? 'admin'
          : data.get('role') === 'publisher'
            ? 'publisher'
            : 'editor';
      const requestedMethod = data.get('provisioningMethod');
      const provisioningMethod =
        requestedMethod === null
          ? defaultProvisioningMethod()
          : requestedMethod;
      const values = {
        email,
        name,
        role,
        provisioningMethod: String(provisioningMethod)
      };

      if (!email.includes('@') || !name) {
        return fail(400, {
          success: false,
          message: 'Name and email are required.',
          code: 'users.name_and_email_required',
          values
        });
      }
      if (!isUserProvisioningMethod(provisioningMethod)) {
        return fail(400, {
          success: false,
          message: 'Choose a valid account setup method.',
          code: 'users.invalid_setup_method',
          values
        });
      }

      const accountPassword = randomBytes(
        provisioningMethod === 'temporary_password' ? 18 : 32
      ).toString('base64url');
      let createdUserId: string | undefined;
      let invitationId: string | undefined;

      try {
        const created = await auth.api.createUser({
          body: { email, name, password: accountPassword, role },
          headers: event.request.headers
        });
        createdUserId = String(
          created.user?.id ?? created.data?.user?.id ?? ''
        );
        if (!createdUserId) {
          throw new Error('The account was created without a user identifier.');
        }

        await db.insert(userProvisioning).values({
          userId: createdUserId,
          method: provisioningMethod,
          mustChangePassword: provisioningMethod === 'temporary_password',
          provisionedBy: access.user.id
        });

        if (provisioningMethod === 'email_link') {
          invitationId = randomUUID();
          await db.insert(invitations).values({
            id: invitationId,
            email,
            role,
            tokenHash: createHash('sha256')
              .update(randomBytes(32))
              .digest('hex'),
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
            invitedBy: access.user.id
          });
          await auth.api.requestPasswordReset({
            body: { email, redirectTo: '/admin/reset-password' },
            headers: event.request.headers
          });
          return {
            success: true,
            message: `Account created and setup link sent to ${email}.`,
            code: 'users.invitation_sent',
            params: { email },
            provisioningMethod,
            values: undefined
          };
        }

        return {
          success: true,
          message: `Account created for ${email}. Copy the temporary password now; it will not be shown again.`,
          code: 'users.account_created',
          params: { email },
          provisioningMethod,
          createdEmail: email,
          temporaryPassword: accountPassword,
          values: undefined
        };
      } catch (cause) {
        if (invitationId) {
          await db
            .delete(invitations)
            .where(eq(invitations.id, invitationId))
            .catch(() => undefined);
        }
        if (createdUserId) {
          await auth.api
            .removeUser({
              body: { userId: createdUserId },
              headers: event.request.headers
            })
            .catch(() => undefined);
        }
        return fail(400, {
          success: false,
          message:
            cause instanceof Error
              ? cause.message
              : 'Could not create the account.',
          // A specific cause is shown as it is; the code covers only the
          // generic failure, so its translation never hides the reason.
          ...(cause instanceof Error ? {} : { code: 'users.create_failed' }),
          values
        });
      }
    },
    updateAccess: async (event: {
      locals: App.Locals;
      request: Request;
      getClientAddress(): string;
    }) => {
      const access = requireAdmin(event.locals);
      const data = await event.request.formData();
      const result = await updateUserAccess(
        String(data.get('id') ?? ''),
        {
          updatedAt: String(data.get('updatedAt') ?? ''),
          role:
            data.get('role') === 'admin'
              ? 'admin'
              : data.get('role') === 'publisher'
                ? 'publisher'
                : 'editor',
          banned: data.get('banned') === 'true',
          banReason: String(data.get('banReason') ?? '')
        },
        {
          userId: access.user.id,
          isAdmin: true,
          canPublish: true,
          ipAddress: event.getClientAddress(),
          surface: 'admin'
        }
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...(result.code ? { code: result.code } : {}),
          ...(result.params ? { params: result.params } : {})
        });
      }
      return {
        success: true,
        message: `${result.data.name} access updated.`,
        code: 'users.access_updated',
        params: { label: result.data.name }
      };
    }
  };
}
