// @vitest-environment jsdom
import { stringify } from 'devalue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminFormResult,
  createAdminFormTransport,
  createPageApiTransport
} from '../../packages/cms-sveltekit/src/editor/draft-transport';

type FetchCall = { input: RequestInfo | URL; init?: RequestInit };

const recordingFetch = (respond: (call: FetchCall) => Response) => {
  const calls: FetchCall[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { input, init };
    calls.push(call);
    return respond(call);
  });
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
};

const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  });

const actionResponse = (result: unknown, status = 200) =>
  new Response(JSON.stringify(result), {
    status,
    headers: { 'content-type': 'application/json' }
  });

const signInRedirect = () => {
  const response = new Response('<html></html>', {
    status: 200,
    headers: { 'content-type': 'text/html' }
  });
  Object.defineProperty(response, 'redirected', { value: true });
  Object.defineProperty(response, 'url', {
    value: 'https://example.test/admin/login'
  });
  return response;
};

describe('page API transport', () => {
  it('patches a single page draft and reads the saved version', async () => {
    const body = {
      success: true,
      published: false,
      lockVersion: 8,
      message: 'Draft saved.'
    };
    const { calls, fetch } = recordingFetch(() => jsonResponse(body));
    const transport = createPageApiTransport({ pageId: 'page 1', fetch });

    const outcome = await transport.save({
      intent: 'publish',
      payload: { h1: 'Hello', bodyHtml: '<p>Hi</p>' },
      lockVersion: 7,
      reviewDecision: 'publish_anyway'
    });

    expect(calls).toHaveLength(1);
    expect(String(calls[0].input)).toBe('/api/admin/pages/page%201');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(calls[0].init?.headers).toEqual({
      'content-type': 'application/json',
      accept: 'application/json'
    });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      intent: 'publish',
      reviewDecision: 'publish_anyway',
      h1: 'Hello',
      bodyHtml: '<p>Hi</p>',
      lockVersion: 7
    });
    expect(outcome).toEqual({
      kind: 'saved',
      published: false,
      lockVersion: 8,
      body
    });
  });

  it('omits an empty review decision', async () => {
    const { calls, fetch } = recordingFetch(() =>
      jsonResponse({ success: true, published: true, lockVersion: 9 })
    );
    const transport = createPageApiTransport({ pageId: 'p1', fetch });

    const outcome = await transport.save({
      intent: 'save',
      payload: {},
      lockVersion: 8,
      reviewDecision: ''
    });

    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      intent: 'save',
      lockVersion: 8
    });
    expect(outcome).toMatchObject({ kind: 'saved', published: true });
  });

  it('patches a page pair with both lock versions', async () => {
    const body = {
      success: true,
      published: true,
      source: { lockVersion: 4 },
      target: { lockVersion: 6 },
      message: 'Both pages published.'
    };
    const { calls, fetch } = recordingFetch(() => jsonResponse(body));
    const transport = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'group 1',
      fetch
    });

    const outcome = await transport.savePair?.({
      intent: 'publish-both',
      payload: { source: { h1: 'Source' }, target: { h1: 'Target' } },
      lockVersions: { source: 3, target: 5 },
      reviewDecision: 'publish_anyway'
    });

    expect(String(calls[0].input)).toBe('/api/admin/page-groups/group%201');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      intent: 'publish-both',
      reviewDecision: 'publish_anyway',
      source: { h1: 'Source', lockVersion: 3 },
      target: { h1: 'Target', lockVersion: 5 }
    });
    expect(outcome).toEqual({
      kind: 'saved',
      published: true,
      lockVersion: 6,
      sourceLockVersion: 4,
      body
    });
  });

  it('reports the edited page as published only when the target is', async () => {
    const { fetch } = recordingFetch(() =>
      jsonResponse({
        success: true,
        published: true,
        source: { lockVersion: 4 },
        target: { lockVersion: 6 }
      })
    );
    const transport = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'group',
      fetch
    });
    const send = (intent: 'publish-source' | 'publish-target') =>
      transport.savePair?.({
        intent,
        payload: { source: {}, target: {} },
        lockVersions: { source: 3, target: 5 }
      });

    await expect(send('publish-source')).resolves.toMatchObject({
      kind: 'saved',
      published: false
    });
    await expect(send('publish-target')).resolves.toMatchObject({
      kind: 'saved',
      published: true
    });
  });

  it('uses the fetch that is current when each request is sent', async () => {
    const transport = createPageApiTransport({ pageId: 'p1' });
    const { calls, fetch } = recordingFetch(() =>
      jsonResponse({ success: true, lockVersion: 2 })
    );
    vi.stubGlobal('fetch', fetch);
    try {
      await transport.save({ intent: 'save', payload: {}, lockVersion: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls).toHaveLength(1);
  });

  it('has no pair request without a page group', () => {
    const { fetch } = recordingFetch(() => jsonResponse({}));
    const transport = createPageApiTransport({ pageId: 'p1', fetch });

    expect(transport.savePair).toBeUndefined();
  });

  it('reads a single-page conflict with and without a version', async () => {
    const withVersion = recordingFetch(() =>
      jsonResponse(
        { success: false, conflict: true, lockVersion: 6, message: 'Newer.' },
        409
      )
    );
    const versioned = createPageApiTransport({
      pageId: 'p1',
      fetch: withVersion.fetch
    });
    await expect(
      versioned.save({ intent: 'save', payload: {}, lockVersion: 5 })
    ).resolves.toEqual({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 6 },
      message: 'Newer.'
    });

    const withoutVersion = recordingFetch(() =>
      jsonResponse({ success: false, conflict: true }, 409)
    );
    const blank = createPageApiTransport({
      pageId: 'p1',
      fetch: withoutVersion.fetch
    });
    await expect(
      blank.save({ intent: 'save', payload: {}, lockVersion: 5 })
    ).resolves.toEqual({
      kind: 'conflict',
      conflict: { pair: false },
      message: 'This page was changed elsewhere. Reload it before saving.'
    });
  });

  it('reads a pair conflict with and without versions', async () => {
    const complete = recordingFetch(() =>
      jsonResponse(
        {
          success: false,
          conflict: true,
          sourceLockVersion: 4,
          targetLockVersion: 9
        },
        409
      )
    );
    const pair = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'g1',
      fetch: complete.fetch
    });
    await expect(
      pair.savePair?.({
        intent: 'save',
        payload: { source: {}, target: {} },
        lockVersions: { source: 3, target: 8 }
      })
    ).resolves.toMatchObject({
      kind: 'conflict',
      conflict: { pair: true, sourceLockVersion: 4, targetLockVersion: 9 }
    });

    const incomplete = recordingFetch(() =>
      jsonResponse(
        { success: false, conflict: true, sourceLockVersion: 4 },
        409
      )
    );
    const partial = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'g1',
      fetch: incomplete.fetch
    });
    await expect(
      partial.savePair?.({
        intent: 'save',
        payload: { source: {}, target: {} },
        lockVersions: { source: 3, target: 8 }
      })
    ).resolves.toMatchObject({
      kind: 'conflict',
      conflict: { pair: true, sourceLockVersion: 4 }
    });
  });

  it('reads refusals with their body and status', async () => {
    const fieldErrors = recordingFetch(() =>
      jsonResponse(
        {
          success: false,
          message: 'Check the fields.',
          fieldErrors: { h1: ['Required.'] }
        },
        400
      )
    );
    const transport = createPageApiTransport({
      pageId: 'p1',
      fetch: fieldErrors.fetch
    });
    await expect(
      transport.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'refused',
      status: 400,
      body: {
        success: false,
        message: 'Check the fields.',
        fieldErrors: { h1: ['Required.'] }
      }
    });

    const validation = recordingFetch(() =>
      jsonResponse(
        {
          success: false,
          validation: {
            fieldErrors: { h1: ['Too long.'] },
            errors: ['Too long.'],
            warnings: []
          }
        },
        422
      )
    );
    const pair = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'g1',
      fetch: validation.fetch
    });
    await expect(
      pair.savePair?.({
        intent: 'save',
        payload: { source: {}, target: {} },
        lockVersions: { source: 1, target: 1 }
      })
    ).resolves.toMatchObject({ kind: 'refused', status: 422 });

    const splitBody = {
      success: false,
      fieldErrors: { source: { h1: ['Source field.'] }, target: {} },
      validation: {
        source: { fieldErrors: {} },
        target: { fieldErrors: { seoTitle: ['Target field.'] } }
      }
    };
    const split = recordingFetch(() => jsonResponse(splitBody, 422));
    const pairSplit = createPageApiTransport({
      pageId: 'target',
      pageGroupId: 'g1',
      fetch: split.fetch
    });
    await expect(
      pairSplit.savePair?.({
        intent: 'publish-both',
        payload: { source: {}, target: {} },
        lockVersions: { source: 1, target: 1 }
      })
    ).resolves.toEqual({ kind: 'refused', status: 422, body: splitBody });
  });

  it('fails, so it can be retried, when the server is in trouble', async () => {
    for (const status of [500, 503, 429, 408]) {
      const { fetch } = recordingFetch(() =>
        jsonResponse({ message: 'Try later.' }, status)
      );
      const transport = createPageApiTransport({ pageId: 'p1', fetch });
      await expect(
        transport.save({ intent: 'save', payload: {}, lockVersion: 1 })
      ).resolves.toEqual({ kind: 'failed', message: 'Try later.' });
    }
    const { fetch } = recordingFetch(() => jsonResponse({}, 502));
    const transport = createPageApiTransport({ pageId: 'p1', fetch });
    await expect(
      transport.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message: 'The server could not save the page.'
    });
  });

  it('fails on an unexpected response, a bad body, a network error and a sign-in redirect', async () => {
    const html = recordingFetch(
      () => new Response('<html></html>', { status: 200 })
    );
    const page = createPageApiTransport({ pageId: 'p1', fetch: html.fetch });
    await expect(
      page.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message:
        'The server returned an unexpected response. Try again in a moment.'
    });

    const brokenJson = recordingFetch(
      () =>
        new Response('{', {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    );
    const broken = createPageApiTransport({
      pageId: 'p1',
      fetch: brokenJson.fetch
    });
    await expect(
      broken.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message:
        'The server returned an unexpected response. Try again in a moment.'
    });

    const offline = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const unreachable = createPageApiTransport({
      pageId: 'p1',
      fetch: offline as unknown as typeof globalThis.fetch
    });
    await expect(
      unreachable.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message:
        'The editor could not reach the server. Check the connection and try again.'
    });

    const redirect = recordingFetch(signInRedirect);
    const signedOut = createPageApiTransport({
      pageId: 'p1',
      fetch: redirect.fetch
    });
    await expect(
      signedOut.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message: 'Sign in again to keep saving.'
    });
  });

  it('fails a 2xx response that did not succeed', async () => {
    const { fetch } = recordingFetch(() => jsonResponse({ saved: true }));
    const transport = createPageApiTransport({ pageId: 'p1', fetch });

    await expect(
      transport.save({ intent: 'save', payload: {}, lockVersion: 1 })
    ).resolves.toEqual({
      kind: 'failed',
      message:
        'The server returned an unexpected response. Try again in a moment.'
    });
  });
});

describe('admin form transport', () => {
  beforeEach(() => {
    document.body.innerHTML = `<form method="POST" action="/admin/edit/en/hello?/save">
      <input name="pageId" value="page-1">
      <input name="lockVersion" value="3">
      <input name="reviewDecision" value="">
      <input name="h1" value="Hello">
    </form>`;
  });

  const form = () => document.querySelector('form') as HTMLFormElement;

  it('posts the form to the save action with the intent and version', async () => {
    const { calls, fetch } = recordingFetch(() =>
      actionResponse({
        type: 'success',
        status: 200,
        data: stringify({
          success: true,
          published: false,
          lockVersion: 4,
          message: 'Draft saved.'
        })
      })
    );
    const transport = createAdminFormTransport({ form, fetch });

    const outcome = await transport.save({
      intent: 'publish',
      payload: {},
      lockVersion: 9,
      reviewDecision: 'publish_anyway'
    });

    expect(calls).toHaveLength(1);
    expect(String(calls[0].input)).toBe(
      'http://localhost:3000/admin/edit/en/hello?/save'
    );
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers).toEqual({
      accept: 'application/json',
      'x-sveltekit-action': 'true'
    });
    const body = calls[0].init?.body as FormData;
    expect(body.get('intent')).toBe('publish');
    expect(body.get('lockVersion')).toBe('9');
    expect(body.get('reviewDecision')).toBe('publish_anyway');
    expect(body.get('pageId')).toBe('page-1');
    expect(body.get('h1')).toBe('Hello');
    expect(outcome).toEqual({
      kind: 'saved',
      published: false,
      lockVersion: 4,
      body: {
        success: true,
        published: false,
        lockVersion: 4,
        message: 'Draft saved.'
      }
    });
  });

  it('sends the values the editor holds over the form fields', async () => {
    const { calls, fetch } = recordingFetch(() =>
      actionResponse({
        type: 'success',
        status: 200,
        data: stringify({ success: true, lockVersion: 4 })
      })
    );
    const transport = createAdminFormTransport({ form, fetch });

    // A collapsed translation section renders no field for the
    // introduction; the editor still holds its value.
    await transport.save({
      intent: 'save',
      payload: { h1: 'Held heading', introduction: 'Held introduction' },
      lockVersion: 3
    });

    const body = calls[0].init?.body as FormData;
    expect(body.getAll('h1')).toEqual(['Held heading']);
    expect(body.get('introduction')).toBe('Held introduction');
    expect(body.get('pageId')).toBe('page-1');
  });

  it('drops an empty review decision from the form data', async () => {
    const { calls, fetch } = recordingFetch(() =>
      actionResponse({
        type: 'success',
        status: 200,
        data: stringify({ success: true, lockVersion: 4 })
      })
    );
    const transport = createAdminFormTransport({ form, fetch });

    await transport.save({
      intent: 'save',
      payload: {},
      lockVersion: 3,
      reviewDecision: ''
    });

    const body = calls[0].init?.body as FormData;
    expect(body.has('reviewDecision')).toBe(false);
  });

  it('reads success, failure, conflict, redirect and error action results', async () => {
    const run = async (result: unknown, status = 200) => {
      const { fetch } = recordingFetch(() => actionResponse(result, status));
      const transport = createAdminFormTransport({ form, fetch });
      return transport.save({ intent: 'save', payload: {}, lockVersion: 3 });
    };

    await expect(
      run({
        type: 'failure',
        status: 400,
        data: stringify({
          success: false,
          message: 'Check the fields.',
          fieldErrors: { h1: ['Required.'] }
        })
      })
    ).resolves.toEqual({
      kind: 'refused',
      status: 400,
      body: {
        success: false,
        message: 'Check the fields.',
        fieldErrors: { h1: ['Required.'] }
      }
    });

    await expect(
      run(
        {
          type: 'failure',
          status: 409,
          data: stringify({
            success: false,
            conflict: true,
            lockVersion: 6,
            message: 'Newer.'
          })
        },
        409
      )
    ).resolves.toEqual({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 6 },
      message: 'Newer.'
    });

    await expect(
      run({ type: 'redirect', location: '/admin/login' })
    ).resolves.toEqual({
      kind: 'failed',
      message: 'Sign in again to keep saving.'
    });

    await expect(
      run({ type: 'error', error: { message: 'The action failed.' } })
    ).resolves.toEqual({
      kind: 'failed',
      message: 'The action failed.'
    });

    const offline = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const unreachable = createAdminFormTransport({
      form,
      fetch: offline as unknown as typeof globalThis.fetch
    });
    await expect(
      unreachable.save({ intent: 'save', payload: {}, lockVersion: 3 })
    ).resolves.toEqual({
      kind: 'failed',
      message:
        'The editor could not reach the server. Check the connection and try again.'
    });
  });

  it('patches a page pair through the JSON endpoint', async () => {
    const body = {
      success: true,
      published: false,
      source: { lockVersion: 4 },
      target: { lockVersion: 6 }
    };
    const { calls, fetch } = recordingFetch(() => jsonResponse(body));
    const transport = createAdminFormTransport({
      form,
      pageGroupId: 'group-1',
      fetch
    });

    const outcome = await transport.savePair?.({
      intent: 'save',
      payload: { source: { h1: 'Source' }, target: { h1: 'Target' } },
      lockVersions: { source: 3, target: 5 }
    });

    expect(String(calls[0].input)).toBe('/api/admin/page-groups/group-1');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      intent: 'save',
      source: { h1: 'Source', lockVersion: 3 },
      target: { h1: 'Target', lockVersion: 5 }
    });
    expect(outcome).toEqual({
      kind: 'saved',
      published: false,
      lockVersion: 6,
      sourceLockVersion: 4,
      body
    });
  });

  it('posts an unpublish to the unpublish action with the form page id', async () => {
    const { calls, fetch } = recordingFetch(() =>
      actionResponse({
        type: 'success',
        status: 200,
        data: stringify({
          success: true,
          lockVersion: 9,
          published: false,
          unpublished: true
        })
      })
    );
    const transport = createAdminFormTransport({ form, fetch });

    const outcome = await transport.unpublish?.({ lockVersion: 8 });

    expect(String(calls[0].input)).toBe(
      'http://localhost:3000/admin/edit/en/hello?/unpublish'
    );
    expect(calls[0].init?.method).toBe('POST');
    const body = calls[0].init?.body as FormData;
    expect(body.get('lockVersion')).toBe('8');
    expect(body.get('pageId')).toBe('page-1');
    expect([...body.keys()].sort()).toEqual(['lockVersion', 'pageId']);
    expect(outcome).toEqual({
      kind: 'saved',
      published: false,
      lockVersion: 9,
      body: {
        success: true,
        lockVersion: 9,
        published: false,
        unpublished: true
      }
    });
  });

  it('reads an unpublish conflict from the details fallback', async () => {
    const { fetch } = recordingFetch(() =>
      actionResponse({
        type: 'failure',
        status: 409,
        data: stringify({
          success: false,
          message: 'This page changed elsewhere.',
          details: { currentLockVersion: 12 }
        })
      })
    );
    const transport = createAdminFormTransport({ form, fetch });

    await expect(transport.unpublish?.({ lockVersion: 8 })).resolves.toEqual({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 12 },
      message: 'This page changed elsewhere.'
    });
  });
});

describe('admin form action results', () => {
  it('fails an action that reports server trouble, so it can be retried', async () => {
    document.body.innerHTML = `<form method="POST" action="/admin/edit/en/hello?/save">
      <input name="pageId" value="page-1">
    </form>`;
    const { fetch } = recordingFetch(() =>
      actionResponse({
        type: 'failure',
        status: 503,
        data: stringify({ success: false, message: 'Busy.' })
      })
    );
    const transport = createAdminFormTransport({
      form: () => document.querySelector('form') as HTMLFormElement,
      fetch
    });
    await expect(
      transport.save({ intent: 'save', payload: {}, lockVersion: 3 })
    ).resolves.toEqual({ kind: 'failed', message: 'Busy.' });
  });

  it('reads the result a form submitted without JavaScript left behind', () => {
    expect(adminFormResult(undefined)).toBeUndefined();
    expect(adminFormResult({ success: true })).toBeUndefined();

    expect(
      adminFormResult({ success: true, lockVersion: 4, published: false })
    ).toEqual({
      request: 'save',
      outcome: {
        kind: 'saved',
        published: false,
        lockVersion: 4,
        body: { success: true, lockVersion: 4, published: false }
      }
    });
    expect(
      adminFormResult({ success: true, lockVersion: 5, unpublished: true })
    ).toMatchObject({ request: 'unpublish', outcome: { kind: 'saved' } });

    const refused = {
      success: false,
      message: 'Check the fields.',
      fieldErrors: { h1: ['Required.'] },
      values: { h1: '', lockVersion: '8' }
    };
    expect(adminFormResult(refused)).toEqual({
      request: 'save',
      outcome: { kind: 'refused', status: 0, body: refused },
      submittedLockVersion: 8
    });

    expect(
      adminFormResult({
        success: false,
        conflict: true,
        lockVersion: 9,
        message: 'Changed elsewhere.',
        values: { h1: 'Mine', lockVersion: '8' }
      })
    ).toEqual({
      request: 'save',
      outcome: {
        kind: 'conflict',
        conflict: { pair: false, lockVersion: 9 },
        message: 'Changed elsewhere.'
      },
      submittedLockVersion: 8
    });

    // An unpublish posts no draft, and the page was loaded again after it:
    // its conflict is reported as a message, not as competing drafts.
    const unpublishConflict = {
      success: false,
      conflict: true,
      lockVersion: 9,
      message: 'Read it again before unpublishing.'
    };
    expect(adminFormResult(unpublishConflict)).toEqual({
      request: 'unpublish',
      outcome: { kind: 'refused', status: 0, body: unpublishConflict }
    });
  });
});
