import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDraftSession,
  type DraftSessionOptions
} from '../../packages/cms-sveltekit/src/editor/draft-session.svelte';
import type {
  DraftOutcome,
  DraftTransport
} from '../../packages/cms-sveltekit/src/editor/draft-transport';

type Payload = { h1: string };
type PairPayload = { source: Payload; target: Payload };

type PendingCall = {
  kind: 'save' | 'pair' | 'unpublish';
  request: any;
  resolve(outcome: DraftOutcome): void;
  reject(error: unknown): void;
};

function fakeTransport() {
  const calls: PendingCall[] = [];
  const pending = (
    kind: PendingCall['kind'],
    request: unknown
  ): Promise<DraftOutcome> => {
    let resolve!: (outcome: DraftOutcome) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<DraftOutcome>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    calls.push({ kind, request, resolve, reject });
    return promise;
  };
  const transport: DraftTransport<Payload, PairPayload> = {
    save: (request) => pending('save', request),
    savePair: (request) => pending('pair', request),
    unpublish: (request) => pending('unpublish', request)
  };
  return { transport, calls };
}

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};

const advance = (milliseconds: number) =>
  vi.advanceTimersByTimeAsync(milliseconds);

const saved = (
  lockVersion: number,
  extra: {
    published?: boolean;
    sourceLockVersion?: number;
    body?: Record<string, unknown>;
  } = {}
): DraftOutcome => ({
  kind: 'saved',
  published: extra.published ?? false,
  lockVersion,
  ...(extra.sourceLockVersion !== undefined
    ? { sourceLockVersion: extra.sourceLockVersion }
    : {}),
  body: extra.body ?? { success: true, lockVersion }
});

function setup(
  overrides: Partial<DraftSessionOptions<Payload, PairPayload>> = {}
) {
  const { transport, calls } = fakeTransport();
  const state = { pair: false, h1: 'A' };
  const applySaved = vi.fn();
  const reload = vi.fn();
  const session = createDraftSession<Payload, PairPayload>({
    transport,
    lockVersion: 5,
    sourceLockVersion: 2,
    autosaveDelay: 1400,
    payload: () => ({ h1: state.h1 }),
    pairChanged: () => state.pair,
    pairPayload: () => ({
      source: { h1: state.h1 },
      target: { h1: state.h1 }
    }),
    applySaved,
    reload,
    ...overrides
  });
  return { session, calls, state, applySaved, reload };
}

describe('draft session scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves once after the debounce and restarts it on each change', async () => {
    const { session, calls, state } = setup();

    session.markChanged();
    expect(session.status).toBe('dirty');
    expect(session.busy).toBe(false);
    await advance(1000);
    expect(calls).toHaveLength(0);

    session.markChanged();
    state.h1 = 'B';
    await advance(1399);
    expect(calls).toHaveLength(0);

    await advance(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].kind).toBe('save');
    expect(calls[0].request).toEqual({
      intent: 'save',
      payload: { h1: 'B' },
      lockVersion: 5
    });
    expect(session.busy).toBe(true);
    expect(session.status).toBe('saving');

    calls[0].resolve(saved(6));
    await flush();
    expect(session.busy).toBe(false);
    expect(session.status).toBe('saved');
    session.dispose();
  });

  it('holds autosave while the draft is replaced, and lets it go after', async () => {
    const { session, calls } = setup();

    session.markChanged();
    const release = session.hold();
    await advance(5000);
    expect(calls).toHaveLength(0);
    // Changes while held wait too.
    session.markChanged();
    await advance(5000);
    expect(calls).toHaveLength(0);
    expect(session.unsavedChanges).toBe(true);

    release();
    release();
    await advance(1400);
    expect(calls).toHaveLength(1);
    calls[0].resolve(saved(6));
    await flush();
    expect(session.status).toBe('saved');
    session.dispose();
  });

  it('does not autosave when the delay is zero', async () => {
    const { session, calls } = setup({ autosaveDelay: 0 });

    session.markChanged();
    await advance(10_000);
    expect(calls).toHaveLength(0);
    expect(session.status).toBe('dirty');
    session.dispose();
  });

  it('never sends two requests at once', async () => {
    const { session, calls } = setup();

    session.save();
    session.publish({ intent: 'publish-both' });
    session.unpublish();
    session.save();
    expect(calls).toHaveLength(1);

    calls[0].resolve(saved(6));
    await flush();
    expect(calls).toHaveLength(2);
    // The unpublish was requested last and runs next.
    expect(calls[1].kind).toBe('unpublish');
    calls[1].resolve(saved(7));
    await flush();
    expect(calls).toHaveLength(2);
    session.dispose();
  });

  it('keeps a publish ahead of later saves and autosaves', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.save();
    session.publish({
      intent: 'publish-source',
      reviewDecision: 'publish_anyway'
    });
    session.save();
    session.markChanged();
    expect(calls).toHaveLength(1);

    calls[0].resolve(saved(6, { sourceLockVersion: 3 }));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1].kind).toBe('pair');
    expect(calls[1].request.intent).toBe('publish-source');
    expect(calls[1].request.reviewDecision).toBe('publish_anyway');
    session.dispose();
  });

  it('replaces a queued publish with a later publish', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.save();
    session.publish({ intent: 'publish-source' });
    session.publish({ intent: 'publish-target' });

    calls[0].resolve(saved(6, { sourceLockVersion: 3 }));
    await flush();
    expect(calls[1].request.intent).toBe('publish-target');
    session.dispose();
  });

  it('keeps a queued pair publish on the pair route after the pair is saved', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.save();
    session.publish({ intent: 'publish-source' });
    // The save in flight stores the source, so the pair has no changes left.
    state.pair = false;
    calls[0].resolve(saved(6, { sourceLockVersion: 3 }));
    await flush();

    expect(calls[1].kind).toBe('pair');
    expect(calls[1].request.intent).toBe('publish-source');
    expect(calls[1].request.lockVersions).toEqual({ source: 3, target: 6 });

    calls[1].resolve(saved(7, { sourceLockVersion: 4 }));
    await flush();
    session.publish();
    expect(calls[2].kind).toBe('save');
    expect(calls[2].request.intent).toBe('publish');
    session.dispose();
  });

  it('lets an explicit save replace a queued autosave', async () => {
    const { session, calls } = setup();

    session.save();
    session.markChanged();
    session.save();

    calls[0].resolve(saved(6));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1].kind).toBe('save');
    expect(calls[1].request.intent).toBe('save');

    calls[1].resolve(saved(7));
    await flush();
    expect(calls).toHaveLength(2);
    session.dispose();
  });

  it('skips a queued save that the request in flight already covered', async () => {
    const { session, calls } = setup();

    session.markChanged();
    session.save();
    session.save();
    calls[0].resolve(saved(6));
    await flush();

    expect(calls).toHaveLength(1);
    expect(session.status).toBe('saved');
    session.dispose();
  });

  it('saves a change made in flight immediately with the accepted version', async () => {
    const { session, calls } = setup();

    session.save();
    session.markChanged();
    calls[0].resolve(saved(7));
    await flush();

    expect(calls).toHaveLength(2);
    expect(calls[1].request.lockVersion).toBe(7);
    expect(session.status).toBe('saving');
    session.dispose();
  });

  it('chooses the pair request and reads the payload when sending', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.markChanged();
    state.h1 = 'Later';
    await advance(1400);

    expect(calls[0].kind).toBe('pair');
    expect(calls[0].request).toEqual({
      intent: 'save',
      payload: {
        source: { h1: 'Later' },
        target: { h1: 'Later' }
      },
      lockVersions: { source: 2, target: 5 }
    });

    calls[0].resolve(saved(6, { sourceLockVersion: 3 }));
    await flush();

    state.pair = false;
    session.save();
    expect(calls[1].kind).toBe('save');
    expect(calls[1].request.lockVersion).toBe(6);
    session.dispose();
  });
});

describe('draft session outcomes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('adopts an accepted publish and reports it as current', async () => {
    const { session, calls, applySaved } = setup({
      isLive: true,
      hasUnpublishedChanges: true
    });
    const body = {
      success: true,
      published: true,
      lockVersion: 9,
      message: 'Page published.'
    };

    session.publish();
    calls[0].resolve({
      kind: 'saved',
      published: true,
      lockVersion: 9,
      sourceLockVersion: 4,
      body
    });
    await flush();

    expect(session.lockVersion).toBe(9);
    expect(session.sourceLockVersion).toBe(4);
    expect(session.status).toBe('saved');
    expect(session.message).toBe('');
    expect(session.isLive).toBe(true);
    expect(session.hasUnpublishedChanges).toBe(false);
    expect(applySaved).toHaveBeenCalledWith(body, {
      current: true,
      published: true,
      pair: false
    });
    session.dispose();
  });

  it('marks a live draft as unpublished after an accepted draft save', async () => {
    const { session, calls } = setup({
      isLive: true,
      hasUnpublishedChanges: false
    });

    session.save();
    calls[0].resolve(saved(6));
    await flush();

    expect(session.isLive).toBe(true);
    expect(session.hasUnpublishedChanges).toBe(true);
    session.dispose();
  });

  it('splits a refused draft save into draft issues and keeps the version', async () => {
    const { session, calls } = setup();

    session.markChanged();
    session.save();
    calls[0].resolve({
      kind: 'refused',
      status: 400,
      body: {
        success: false,
        message: 'Check the fields.',
        fieldErrors: { h1: ['Required.'] }
      }
    });
    await flush();

    expect(session.status).toBe('error');
    expect(session.message).toBe('Check the fields.');
    expect(session.lockVersion).toBe(5);
    expect(session.unsavedChanges).toBe(true);
    expect(session.draftIssues.fields).toEqual({ h1: ['Required.'] });
    expect(session.draftIssues.blockers).toEqual([
      { message: 'Required.', target: 'h1' }
    ]);
    expect(session.publishIssues.blockers).toEqual([]);
    session.dispose();
  });

  it('splits a refused publish into draft and publication issues', async () => {
    const { session, calls } = setup();

    session.publish();
    calls[0].resolve({
      kind: 'refused',
      status: 422,
      body: {
        success: false,
        fieldErrors: { h1: ['Draft field.'] },
        validation: {
          fieldErrors: { seoTitle: ['Publish field.'] },
          errors: ['Publish field.'],
          warnings: ['A warning.']
        },
        structuredContentIssues: [
          {
            severity: 'error',
            code: 'invalid',
            path: 'structuredContent.surfaces.x',
            message: 'Bad surface.'
          }
        ]
      }
    });
    await flush();

    expect(session.draftIssues.fields).toEqual({ h1: ['Draft field.'] });
    expect(session.publishIssues.fields).toEqual({
      seoTitle: ['Publish field.']
    });
    expect(session.publishIssues.warnings).toEqual(['A warning.']);
    expect(session.publishIssues.structured).toHaveLength(1);
    expect(session.issues.blockers.map((blocker) => blocker.message)).toEqual([
      'Draft field.',
      'Publish field.',
      'Bad surface.'
    ]);
    session.dispose();
  });

  it('keeps pair refusal issues on their sides', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.publish({ intent: 'publish-both' });
    calls[0].resolve({
      kind: 'refused',
      status: 422,
      body: {
        success: false,
        fieldErrors: {
          source: { h1: ['Source field.'] },
          target: { h1: ['Target field.'] }
        },
        validation: {
          source: { fieldErrors: {} },
          target: {
            fieldErrors: { seoTitle: ['Target publish field.'] },
            errors: ['Target publish field.']
          }
        }
      }
    });
    await flush();

    expect(session.draftIssues.blockers).toEqual([
      { message: 'Source field.', target: 'h1', side: 'source' },
      { message: 'Target field.', target: 'h1', side: 'target' }
    ]);
    expect(session.publishIssues.blockers).toEqual([
      { message: 'Target publish field.', target: 'seoTitle', side: 'target' }
    ]);
    session.dispose();
  });

  it('clears publication issues after any accepted publish', async () => {
    const { session, calls, state } = setup({ isLive: true });
    state.pair = true;

    session.publish({ intent: 'publish-both' });
    calls[0].resolve({
      kind: 'refused',
      status: 422,
      body: {
        success: false,
        validation: {
          source: {
            fieldErrors: { seoTitle: ['Source publish field.'] },
            errors: ['Source publish field.']
          },
          target: { fieldErrors: {} }
        }
      }
    });
    await flush();
    expect(session.publishIssues.blockers).toHaveLength(1);

    // Publishing only the source saves this page as a draft.
    session.publish({ intent: 'publish-source' });
    calls[1].resolve(saved(6, { sourceLockVersion: 3 }));
    await flush();
    expect(session.publishIssues.blockers).toEqual([]);
    expect(session.isLive).toBe(true);
    expect(session.hasUnpublishedChanges).toBe(true);
    session.dispose();
  });

  it('stops at a conflict and refuses new requests until overwritten', async () => {
    const { session, calls, applySaved } = setup();

    session.markChanged();
    session.save();
    calls[0].resolve({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 8 },
      message: 'Newer version.'
    });
    await flush();

    expect(session.status).toBe('conflict');
    expect(session.conflict).toEqual({
      pair: false,
      lockVersion: 8,
      request: 'save'
    });
    expect(session.canOverwrite).toBe(true);
    expect(session.lockVersion).toBe(5);
    expect(session.unsavedChanges).toBe(true);

    session.save();
    session.publish();
    session.unpublish();
    expect(calls).toHaveLength(1);

    session.overwrite();
    expect(session.conflict).toBeNull();
    expect(session.lockVersion).toBe(8);
    expect(calls).toHaveLength(2);
    expect(calls[1].request.lockVersion).toBe(8);
    expect(session.status).toBe('saving');
    expect(applySaved).not.toHaveBeenCalled();
    session.dispose();
  });

  it('does not offer overwrite without the versions it needs', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.save();
    calls[0].resolve({
      kind: 'conflict',
      conflict: { pair: true, sourceLockVersion: 3 },
      message: 'Newer version.'
    });
    await flush();

    expect(session.status).toBe('conflict');
    expect(session.canOverwrite).toBe(false);
    session.overwrite();
    expect(session.conflict).toEqual({
      pair: true,
      sourceLockVersion: 3,
      request: 'save'
    });
    expect(calls).toHaveLength(1);
    session.dispose();
  });

  it('overwrites a pair conflict with both versions', async () => {
    const { session, calls, state } = setup();
    state.pair = true;

    session.save();
    calls[0].resolve({
      kind: 'conflict',
      conflict: {
        pair: true,
        sourceLockVersion: 3,
        targetLockVersion: 9
      },
      message: 'Newer version.'
    });
    await flush();

    expect(session.canOverwrite).toBe(true);
    session.overwrite();
    expect(session.sourceLockVersion).toBe(3);
    expect(session.lockVersion).toBe(9);
    expect(calls[1].kind).toBe('pair');
    expect(calls[1].request.lockVersions).toEqual({ source: 3, target: 9 });
    session.dispose();
  });

  it('reloads without the leave confirmation and carries on if the page stays', async () => {
    let confirmationDuringReload: boolean | undefined;
    const { session, calls, reload } = setup({
      reload: () => {
        confirmationDuringReload = session.leaveRequiresConfirmation();
      }
    });

    session.markChanged();
    session.save();
    calls[0].resolve({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 8 },
      message: 'Newer version.'
    });
    await flush();

    session.loadNewer();
    expect(reload).not.toHaveBeenCalled();
    expect(confirmationDuringReload).toBe(false);
    expect(session.disposed).toBe(false);
    expect(session.leaveRequiresConfirmation()).toBe(true);
    expect(session.canOverwrite).toBe(true);
    session.dispose();
  });

  it('never overwrites a draft after an unpublish conflict', async () => {
    const { session, calls } = setup({ isLive: true });

    session.unpublish();
    calls[0].resolve({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 8 },
      message: 'Changed elsewhere.'
    });
    await flush();

    expect(session.status).toBe('conflict');
    expect(session.conflict?.request).toBe('unpublish');
    expect(session.canOverwrite).toBe(false);
    expect(session.unsavedChanges).toBe(false);
    session.overwrite();
    expect(calls).toHaveLength(1);
    expect(session.isLive).toBe(true);
    session.dispose();
  });

  it('keeps the edits after a failure and autosaves on the next change', async () => {
    const { session, calls } = setup();

    session.save();
    calls[0].reject(new TypeError('offline'));
    await flush();

    expect(session.status).toBe('error');
    expect(session.message).toBe(
      'The editor could not reach the server. Check the connection and try again.'
    );
    expect(session.lockVersion).toBe(5);

    session.markChanged();
    await advance(1400);
    expect(calls).toHaveLength(2);
    calls[1].resolve(saved(6));
    await flush();
    expect(session.status).toBe('saved');
    session.dispose();
  });

  it('holds a publish waiting behind a failed save for "Try again"', async () => {
    const { session, calls } = setup();

    session.save();
    session.markChanged();
    session.publish({ reviewDecision: 'publish_anyway' });
    calls[0].resolve({ kind: 'failed', message: 'Offline.' });
    await flush();
    await advance(1400);

    // Nothing is sent unasked.
    expect(calls).toHaveLength(1);
    expect(session.status).toBe('error');
    expect(session.unsavedChanges).toBe(true);
    expect(session.canRetry).toBe(true);

    session.retry();
    expect(calls).toHaveLength(2);
    expect(calls[1].request.intent).toBe('publish');
    expect(calls[1].request.reviewDecision).toBe('publish_anyway');
    calls[1].resolve(saved(6, { published: true }));
    await flush();
    expect(session.isLive).toBe(true);
    expect(session.unsavedChanges).toBe(false);
    session.dispose();
  });

  it('drops a waiting publish when the save before it is refused', async () => {
    const { session, calls } = setup();

    session.save();
    session.publish();
    calls[0].resolve({
      kind: 'refused',
      status: 400,
      body: { success: false, message: 'A page heading is required.' }
    });
    await flush();

    expect(calls).toHaveLength(1);
    expect(session.status).toBe('error');
    expect(session.canRetry).toBe(false);
    session.dispose();
  });

  it('keeps a status message from a failed transport', async () => {
    const { session, calls } = setup();

    session.save();
    calls[0].resolve({
      kind: 'failed',
      message: 'The server returned an unexpected response.'
    });
    await flush();

    expect(session.status).toBe('error');
    expect(session.message).toBe('The server returned an unexpected response.');
    session.dispose();
  });

  it('retries a failed request with its intent, but not a refused one', async () => {
    const { session, calls } = setup();
    expect(session.canRetry).toBe(false);

    session.save();
    calls[0].resolve({
      kind: 'refused',
      status: 400,
      body: { success: false, message: 'No.' }
    });
    await flush();
    expect(session.canRetry).toBe(false);
    session.retry();
    expect(calls).toHaveLength(1);

    session.save();
    calls[1].resolve({ kind: 'failed', message: 'Offline.' });
    await flush();
    expect(session.canRetry).toBe(true);
    session.retry();
    expect(session.canRetry).toBe(false);
    expect(calls).toHaveLength(3);
    expect(calls[2].request.intent).toBe('save');
    calls[2].resolve(saved(6));
    await flush();
    expect(session.canRetry).toBe(false);

    session.publish({
      intent: 'publish-source',
      reviewDecision: 'publish_anyway'
    });
    calls[3].resolve({
      kind: 'failed',
      message: 'Offline.'
    });
    await flush();

    session.retry();
    expect(calls[4].kind).toBe('pair');
    expect(calls[4].request.intent).toBe('publish-source');
    expect(calls[4].request.reviewDecision).toBe('publish_anyway');
    session.dispose();
  });

  it('never offers to retry an unpublish', async () => {
    const { session, calls } = setup({ isLive: true });

    session.save();
    calls[0].resolve({ kind: 'failed', message: 'Offline.' });
    await flush();
    expect(session.canRetry).toBe(true);

    session.unpublish();
    calls[1].resolve({ kind: 'failed', message: 'Offline.' });
    await flush();
    expect(session.status).toBe('error');
    expect(session.canRetry).toBe(false);
    session.retry();
    expect(calls).toHaveLength(2);
    session.dispose();
  });

  it('sends the review decision once and not on the next save', async () => {
    const { session, calls } = setup();

    session.publish({ reviewDecision: 'publish_anyway' });
    expect(calls[0].request.reviewDecision).toBe('publish_anyway');
    calls[0].resolve(saved(6, { published: true }));
    await flush();

    session.markChanged();
    await advance(1400);
    expect(calls[1].request.reviewDecision).toBeUndefined();
    session.dispose();
  });

  it('unpublishes, then saves changes with the new version', async () => {
    const { session, calls, state } = setup({
      isLive: true,
      hasUnpublishedChanges: false
    });

    session.unpublish();
    expect(calls[0].kind).toBe('unpublish');
    expect(calls[0].request).toEqual({ lockVersion: 5 });
    expect(session.isLive).toBe(true);

    state.h1 = 'Changed';
    session.markChanged();
    calls[0].resolve(saved(10));
    await flush();

    expect(session.isLive).toBe(false);
    expect(session.hasUnpublishedChanges).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].kind).toBe('save');
    expect(calls[1].request.lockVersion).toBe(10);
    expect(calls[1].request.payload).toEqual({ h1: 'Changed' });
    session.dispose();
  });
});

describe('draft session and removed markup', () => {
  const entry = {
    code: 'page.block_taken_apart',
    message: 'The block does not stay whole.',
    params: { block: 'Cards', markup: '<div>' }
  };
  const refusal = (removedMarkup: unknown): DraftOutcome => ({
    kind: 'refused',
    status: 422,
    body: {
      success: false,
      code: 'page.markup_removal_unacknowledged',
      message: 'Nothing was saved.',
      removedMarkup
    }
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends a refused publish again, with its choices, once the loss is accepted', async () => {
    const { session, calls } = setup();
    session.acceptMarkupRemoval();
    expect(calls).toHaveLength(0);

    session.markChanged();
    session.publish({ reviewDecision: 'publish_anyway' });
    expect(calls[0].request.acknowledgeRemovedMarkup).toBeUndefined();
    calls[0].resolve(refusal([entry]));
    await flush();
    expect(session.markupRefusal).toEqual({
      request: 'publish',
      issues: [entry]
    });
    expect(session.unsavedChanges).toBe(true);

    session.acceptMarkupRemoval();
    expect(calls[1].request).toMatchObject({
      intent: 'publish',
      reviewDecision: 'publish_anyway',
      acknowledgeRemovedMarkup: true
    });
    calls[1].resolve(
      saved(6, { published: true, body: { removedMarkup: [entry] } })
    );
    await flush();
    expect(session.markupRefusal).toBeNull();

    // The acceptance covers one request; the next save asks again.
    session.markChanged();
    session.save();
    expect(calls[2].request.acknowledgeRemovedMarkup).toBeUndefined();
  });

  it('does not let an acceptance cover edits made after the refusal', async () => {
    const { session, calls } = setup();
    session.save();
    session.markChanged();
    calls[0].resolve(refusal([entry]));
    await flush();
    session.acceptMarkupRemoval();
    expect(calls[1].request.acknowledgeRemovedMarkup).toBeUndefined();

    // Refused again for the draft as it is now, which can be accepted.
    calls[1].resolve(refusal([entry]));
    await flush();
    session.acceptMarkupRemoval();
    expect(calls[2].request.acknowledgeRemovedMarkup).toBe(true);

    // A failure on the way keeps the acceptance, but only for that draft.
    calls[2].reject(new Error('offline'));
    await flush();
    session.markChanged();
    session.save();
    expect(calls[3].request.acknowledgeRemovedMarkup).toBeUndefined();
  });

  it('keeps what a save removed through later saves until it is dismissed', async () => {
    const { session, calls, state } = setup();
    state.pair = true;
    session.save();
    calls[0].resolve(
      saved(6, {
        sourceLockVersion: 3,
        body: { removedMarkup: { source: [entry], target: [] } }
      })
    );
    await flush();
    expect(session.removedMarkup).toEqual([{ ...entry, side: 'source' }]);

    session.save();
    calls[1].resolve(saved(7, { sourceLockVersion: 4 }));
    await flush();
    expect(session.removedMarkup).toHaveLength(1);
    session.dismissRemovedMarkup();
    expect(session.removedMarkup).toEqual([]);
  });
});

describe('draft session unpublish and pending requests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps refused draft edits unsaved through an unpublish', async () => {
    const { session, calls, applySaved } = setup({ isLive: true });
    session.markChanged();
    session.save();
    calls[0].resolve({
      kind: 'refused',
      status: 400,
      body: { success: false, fieldErrors: { h1: ['Add a heading.'] } }
    });
    await flush();
    expect(session.status).toBe('error');
    const refusedIssues = session.draftIssues;
    expect(refusedIssues.fields.h1).toEqual(['Add a heading.']);

    session.unpublish();
    calls[1].resolve(saved(10, { body: { success: true, lockVersion: 10 } }));
    await flush();

    expect(session.isLive).toBe(false);
    expect(session.lockVersion).toBe(10);
    expect(session.draftIssues).toBe(refusedIssues);
    expect(applySaved).not.toHaveBeenCalled();
    expect(calls).toHaveLength(3);
    expect(calls[2].kind).toBe('save');
    expect(calls[2].request.lockVersion).toBe(10);
    expect(session.status).toBe('saving');
    session.dispose();
  });

  it('reports a clean unpublish as saved without saving again', async () => {
    const applyUnpublished = vi.fn();
    const { session, calls, applySaved } = setup({
      isLive: true,
      applyUnpublished
    });
    session.unpublish();
    calls[0].resolve(
      saved(6, { body: { success: true, lockVersion: 6, message: 'Gone.' } })
    );
    await flush();
    expect(session.status).toBe('saved');
    expect(calls).toHaveLength(1);
    expect(applyUnpublished).toHaveBeenCalledWith({
      success: true,
      lockVersion: 6,
      message: 'Gone.'
    });
    expect(applySaved).not.toHaveBeenCalled();
    session.dispose();
  });

  it('names the request in flight', async () => {
    const { session, calls } = setup({ isLive: true });
    expect(session.pending).toBeNull();
    session.save();
    expect(session.pending).toBe('save');
    expect(session.busy).toBe(true);
    calls[0].resolve(saved(6));
    await flush();
    expect(session.pending).toBeNull();
    expect(session.busy).toBe(false);

    session.publish();
    expect(session.pending).toBe('publish');
    calls[1].resolve(saved(7, { published: true }));
    await flush();

    session.unpublish();
    expect(session.pending).toBe('unpublish');
    calls[2].resolve(saved(8));
    await flush();
    expect(session.pending).toBeNull();
    session.dispose();
  });
});

describe('draft session lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for confirmation only while edits are unsaved', async () => {
    const { session, calls } = setup();

    expect(session.leaveRequiresConfirmation()).toBe(false);
    session.markChanged();
    expect(session.leaveRequiresConfirmation()).toBe(true);

    await advance(1400);
    expect(session.leaveRequiresConfirmation()).toBe(true);
    calls[0].resolve(saved(6));
    await flush();
    expect(session.leaveRequiresConfirmation()).toBe(false);

    session.markChanged();
    session.save();
    calls[1].resolve({
      kind: 'refused',
      status: 400,
      body: { success: false }
    });
    await flush();
    expect(session.leaveRequiresConfirmation()).toBe(true);

    session.save();
    calls[2].resolve({
      kind: 'conflict',
      conflict: { pair: false, lockVersion: 6 },
      message: 'Newer.'
    });
    await flush();
    expect(session.leaveRequiresConfirmation()).toBe(true);

    session.dispose();
    expect(session.leaveRequiresConfirmation()).toBe(false);
  });

  it('loses nothing when a publish or unpublish of saved edits fails', async () => {
    const { session, calls } = setup({ isLive: true });

    session.markChanged();
    session.save();
    calls[0].resolve(saved(6));
    await flush();

    session.publish();
    calls[1].resolve({
      kind: 'refused',
      status: 422,
      body: { success: false, message: 'Blocked.' }
    });
    await flush();
    expect(session.status).toBe('error');
    expect(session.unsavedChanges).toBe(false);

    session.unpublish();
    calls[2].resolve({ kind: 'failed', message: 'Offline.' });
    await flush();
    expect(session.message).toBe('Offline.');
    expect(session.unsavedChanges).toBe(false);
    expect(session.leaveRequiresConfirmation()).toBe(false);
    session.dispose();
  });

  it('ignores a late response and queued work after dispose', async () => {
    const { session, calls, applySaved } = setup();

    session.markChanged();
    expect(session.status).toBe('dirty');
    session.save();
    expect(calls).toHaveLength(1);

    session.dispose();
    await advance(10_000);
    expect(calls).toHaveLength(1);

    calls[0].resolve(saved(9));
    await flush();
    expect(session.status).toBe('saving');
    expect(session.lockVersion).toBe(5);
    expect(applySaved).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });
});

describe('draft session publication scope', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes only this page when source edits arrive while a publish waits', async () => {
    const { session, calls, state } = setup();

    session.markChanged();
    session.save();
    // "Publish" for this page alone, then a source edit before it is sent.
    session.publish();
    state.pair = true;
    session.markChanged();

    calls[0].resolve(saved(6));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1].kind).toBe('pair');
    expect(calls[1].request.intent).toBe('publish-target');
    session.dispose();
  });
});

describe('draft session started from an earlier answer', () => {
  it('shows a refused draft as unsaved, with its issues and no retry', () => {
    const { session } = setup({
      initial: {
        request: 'save',
        outcome: {
          kind: 'refused',
          status: 0,
          body: {
            success: false,
            message: 'Check the highlighted fields.',
            fieldErrors: { h1: ['A page heading is required.'] }
          }
        }
      }
    });

    expect(session.status).toBe('error');
    expect(session.message).toBe('Check the highlighted fields.');
    expect(session.issues.fields.h1).toEqual(['A page heading is required.']);
    expect(session.unsavedChanges).toBe(true);
    expect(session.leaveRequiresConfirmation()).toBe(true);
    expect(session.canRetry).toBe(false);
    session.dispose();
  });

  it('lets a loss the page came back with be accepted, for that draft only', () => {
    const start = () =>
      setup({
        initial: {
          request: 'save',
          outcome: {
            kind: 'refused',
            status: 0,
            body: {
              success: false,
              code: 'page.markup_removal_unacknowledged',
              message: 'Nothing was saved.',
              removedMarkup: [
                {
                  code: 'page.block_taken_apart',
                  message: 'The block does not stay whole.',
                  params: { block: 'Cards', markup: '<div>' }
                }
              ]
            }
          }
        }
      });
    const accepted = start();
    accepted.session.acceptMarkupRemoval();
    expect(accepted.calls[0].request.acknowledgeRemovedMarkup).toBe(true);
    accepted.session.dispose();

    const edited = start();
    edited.session.markChanged();
    edited.session.acceptMarkupRemoval();
    expect(edited.calls[0].request.acknowledgeRemovedMarkup).toBeUndefined();
    edited.session.dispose();
  });

  it('starts in conflict after a save that met a newer version', async () => {
    vi.useFakeTimers();
    try {
      const { session, calls } = setup({
        initial: {
          request: 'save',
          outcome: {
            kind: 'conflict',
            conflict: { pair: false, lockVersion: 9 },
            message: 'Changed elsewhere.'
          }
        }
      });

      expect(session.status).toBe('conflict');
      expect(session.canOverwrite).toBe(true);
      expect(session.unsavedChanges).toBe(true);
      session.markChanged();
      await advance(10_000);
      expect(calls).toHaveLength(0);

      session.overwrite();
      expect(calls).toHaveLength(1);
      expect(calls[0].request.lockVersion).toBe(9);
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the loaded page clean after a refused unpublish or an accepted save', () => {
    const refused = setup({
      initial: {
        request: 'unpublish',
        outcome: {
          kind: 'refused',
          status: 0,
          body: { success: false, message: 'Read it again.' }
        }
      }
    }).session;
    expect(refused.status).toBe('error');
    expect(refused.message).toBe('Read it again.');
    expect(refused.unsavedChanges).toBe(false);
    refused.dispose();

    const accepted = setup({
      initial: {
        request: 'save',
        outcome: saved(5)
      }
    }).session;
    expect(accepted.status).toBe('saved');
    expect(accepted.unsavedChanges).toBe(false);
    accepted.dispose();
  });
});
