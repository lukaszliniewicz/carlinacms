import { fail } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { redirectGuardBusyFailure } from './guard-busy';

type AdminEvent = {
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
};

const context = (event: AdminEvent) =>
  operationContextFromEditor(
    requireAdmin(event.locals),
    event.getClientAddress(),
    'admin'
  );

export async function loadAdminRedirects(
  event: { locals: App.Locals; getClientAddress(): string },
  registry: ServerOperationRegistry
) {
  const access = requireAdmin(event.locals);
  const result = await registry.invoke<any>(
    'redirect.list',
    {},
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  return {
    siteName: getConfiguredSiteDefinition().name,
    redirects: result.ok ? result.data : []
  };
}

export function createAdminRedirectActions(registry: ServerOperationRegistry) {
  return {
    save: async (event: AdminEvent) => {
      const data = await event.request.formData();
      const id = String(data.get('id') ?? '');
      const input = {
        fromPath: String(data.get('fromPath') ?? ''),
        toPath: String(data.get('toPath') ?? ''),
        statusCode: Number(data.get('statusCode')) === 301 ? 301 : 308,
        active: data.has('active'),
        lockVersion: Number(data.get('lockVersion'))
      };
      let result;
      try {
        result = await registry.invoke<any>(
          id ? 'redirect.update' : 'redirect.create',
          id ? { id, input } : input,
          context(event)
        );
      } catch (cause) {
        const busy = redirectGuardBusyFailure(cause);
        if (busy) return busy;
        throw cause;
      }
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
        message: 'Redirect saved.',
        code: 'redirects.saved'
      };
    },
    toggle: async (event: AdminEvent) => {
      const data = await event.request.formData();
      let result;
      try {
        result = await registry.invoke<any>(
          'redirect.update',
          {
            id: String(data.get('id') ?? ''),
            input: {
              active: data.get('active') === 'true',
              lockVersion: Number(data.get('lockVersion'))
            }
          },
          context(event)
        );
      } catch (cause) {
        const busy = redirectGuardBusyFailure(cause);
        if (busy) return busy;
        throw cause;
      }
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
        message: result.data.active
          ? 'Redirect activated.'
          : 'Redirect deactivated.',
        code: result.data.active
          ? 'redirects.activated'
          : 'redirects.deactivated'
      };
    }
  };
}
