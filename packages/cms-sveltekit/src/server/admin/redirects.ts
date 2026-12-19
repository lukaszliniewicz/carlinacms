import { fail } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  createRedirect,
  listRedirects,
  updateRedirect
} from '@carlinacms/sveltekit/server/redirect-service';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { redirectGuardBusyFailure } from './guard-busy';

export async function loadAdminRedirects(event: { locals: App.Locals }) {
  requireAdmin(event.locals);
  const result = await listRedirects();
  return {
    siteName: getConfiguredSiteDefinition().name,
    redirects: result.ok ? result.data : []
  };
}

export const adminRedirectActions = {
  save: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    const id = String(data.get('id') ?? '');
    const input = {
      fromPath: String(data.get('fromPath') ?? ''),
      toPath: String(data.get('toPath') ?? ''),
      statusCode: Number(data.get('statusCode')) === 301 ? 301 : 308,
      active: data.has('active'),
      lockVersion: Number(data.get('lockVersion'))
    };
    const actor = {
      userId: access.user.id,
      isAdmin: true,
      ipAddress: event.getClientAddress(),
      surface: 'admin' as const
    };
    let result;
    try {
      result = id
        ? await updateRedirect(id, input, actor)
        : await createRedirect(input, actor);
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
  toggle: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    let result;
    try {
      result = await updateRedirect(
        String(data.get('id') ?? ''),
        {
          active: data.get('active') === 'true',
          lockVersion: Number(data.get('lockVersion'))
        },
        {
          userId: access.user.id,
          isAdmin: true,
          ipAddress: event.getClientAddress(),
          surface: 'admin'
        }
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
      code: result.data.active ? 'redirects.activated' : 'redirects.deactivated'
    };
  }
};
