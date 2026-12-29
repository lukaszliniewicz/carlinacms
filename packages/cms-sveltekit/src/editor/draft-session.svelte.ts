import type { BeforeNavigate } from '$app/navigation';
import {
  mergeEditorIssues,
  noEditorIssues,
  refusalIssues,
  removedMarkupFromResponse,
  type EditorIssue,
  type EditorIssues
} from './editor-issues';
import type {
  DraftConflict,
  DraftIntent,
  DraftOutcome,
  DraftTransport,
  PairIntent,
  ReviewDecision
} from './draft-transport';
import { translateInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';
import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
import {
  serverTextParts,
  translateServerText,
  type ServerText
} from '@carlinacms/sveltekit/i18n/server-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import { editorText } from './editor.text';

export type {
  DraftConflict,
  DraftIntent,
  DraftOutcome,
  DraftTransport,
  PairIntent,
  ReviewDecision
} from './draft-transport';

export type DraftStatus =
  'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

export interface DraftSessionOptions<Payload, PairPayload = never> {
  readonly transport: DraftTransport<Payload, PairPayload>;
  readonly lockVersion: number;
  readonly sourceLockVersion?: number;
  readonly isLive?: boolean;
  readonly hasUnpublishedChanges?: boolean;
  /** Milliseconds after the last change before a draft autosave. 0 disables autosave. Default 1400. */
  readonly autosaveDelay?: number;
  /** Current values of the page being edited, read when a request is sent. */
  readonly payload: () => Payload;
  /** Whether the next save must save the source and target together. Default: never. */
  readonly pairChanged?: () => boolean;
  readonly pairPayload?: () => PairPayload;
  /**
   * Called after an accepted save with the response body. `current` is false
   * when the page changed while the request was in flight; the editor then
   * keeps its newer values instead of the server's normalised ones.
   */
  readonly applySaved?: (
    body: Record<string, unknown>,
    info: { current: boolean; published: boolean; pair: boolean }
  ) => void;
  /** Called after an accepted unpublish with the response body. */
  readonly applyUnpublished?: (body: Record<string, unknown>) => void;
  /**
   * The answer to a request the browser sent before the editor started, such
   * as a form submitted without JavaScript. The session starts in the state
   * that answer leaves it in.
   */
  readonly initial?: {
    readonly request: DraftRequestKind;
    readonly outcome: DraftOutcome;
  };
  /** Loads the page again. Default: {@link reloadPage}. */
  readonly reload?: () => void;
}

export interface PublishOptions {
  readonly intent?: PairIntent;
  readonly reviewDecision?: ReviewDecision;
}

/** The request in flight, if any. */
export type DraftRequestKind = 'save' | 'publish' | 'unpublish';

export interface DraftSessionConflict extends DraftConflict {
  /** What the server refused. Only a save or publish can be overwritten. */
  readonly request: DraftRequestKind;
}

export interface DraftMarkupRefusal {
  readonly request: 'save' | 'publish';
  readonly issues: readonly EditorIssue[];
}

export interface DraftSession {
  readonly status: DraftStatus;
  readonly pending: DraftRequestKind | null;
  readonly message: string;
  readonly lockVersion: number;
  readonly sourceLockVersion: number;
  readonly conflict: DraftSessionConflict | null;
  readonly canOverwrite: boolean;
  readonly draftIssues: EditorIssues;
  readonly publishIssues: EditorIssues;
  readonly issues: EditorIssues;
  /**
   * What accepted saves took out of the page. It stays until it is dismissed,
   * as the next autosave would otherwise hide it unread.
   */
  readonly removedMarkup: readonly EditorIssue[];
  /** Set while the server refuses a save that would take blocks apart. */
  readonly markupRefusal: DraftMarkupRefusal | null;
  readonly isLive: boolean;
  readonly hasUnpublishedChanges: boolean;
  readonly busy: boolean;
  readonly unsavedChanges: boolean;
  /**
   * The last save or publish failed on the way, not by the server's refusal,
   * and can be sent again.
   */
  readonly canRetry: boolean;
  readonly disposed: boolean;
  markChanged(): void;
  save(): void;
  publish(options?: PublishOptions): void;
  unpublish(): void;
  overwrite(): void;
  dismissRemovedMarkup(): void;
  /** Sends the refused request again and accepts losing the markup. */
  acceptMarkupRemoval(): void;
  loadNewer(): void;
  retry(): void;
  leaveRequiresConfirmation(): boolean;
  /**
   * Holds autosave while the server replaces the draft, as a revert does,
   * so no save of the old draft can follow it. The returned function lets
   * autosave go again, should the replacement fail.
   */
  hold(): () => void;
  dispose(): void;
}

/**
 * `acknowledgedRevision` is the draft whose removals the editor has seen and
 * accepted. The acceptance does not reach a draft edited since.
 */
type Requested =
  | { kind: 'save'; auto?: boolean; acknowledgedRevision?: number }
  | {
      kind: 'publish';
      intent?: PairIntent;
      reviewDecision: ReviewDecision;
      acknowledgedRevision?: number;
    }
  | { kind: 'unpublish' };

const genericRefusal = (request: Requested): string => {
  const language = currentInterfaceLanguage();
  if (request.kind === 'publish')
    return translateInterfaceText(editorText, language, 'publishRefused');
  if (request.kind === 'unpublish')
    return translateInterfaceText(editorText, language, 'unpublishRefused');
  return translateInterfaceText(editorText, language, 'saveRefused');
};

const requestIntent = (request: Requested): DraftIntent =>
  request.kind === 'publish' ? 'publish' : 'save';

const requested = (kind: DraftRequestKind): Requested =>
  kind === 'publish' ? { kind, reviewDecision: '' } : { kind };

/**
 * Loads the page again with a GET. After a form submitted without
 * JavaScript the address still names the form action, and a plain reload
 * would submit the form again.
 */
export function reloadPage(): void {
  const { pathname, search, hash } = window.location;
  // A form action is a query parameter whose name starts with a slash.
  const parts = search.slice(1).split('&').filter(Boolean);
  const kept = parts.filter((part) => !part.startsWith('/'));
  if (kept.length === parts.length) {
    window.location.reload();
    return;
  }
  const query = kept.length ? `?${kept.join('&')}` : '';
  window.location.replace(`${pathname}${query}${hash}`);
}

/**
 * One page draft's dirty tracking, debounced autosave, serialised save,
 * publish and unpublish requests, and save-conflict state.
 */
export function createDraftSession<Payload, PairPayload = never>(
  options: DraftSessionOptions<Payload, PairPayload>
): DraftSession {
  let status = $state<DraftStatus>('idle');
  let message = $state('');
  let lockVersion = $state(options.lockVersion);
  let sourceLockVersion = $state(options.sourceLockVersion ?? 0);
  let conflict = $state.raw<DraftSessionConflict | null>(null);
  let draftIssues = $state.raw<EditorIssues>(noEditorIssues);
  let publishIssues = $state.raw<EditorIssues>(noEditorIssues);
  let isLive = $state(options.isLive ?? false);
  let hasUnpublishedChanges = $state(options.hasUnpublishedChanges ?? false);
  let pending = $state<DraftRequestKind | null>(null);
  const busy = $derived(pending !== null);
  let disposed = $state(false);
  let held = false;

  /** Counts edits; the loaded page is revision 0. */
  let revision = $state(0);
  /** The revision the server last accepted as the draft. */
  let savedRevision = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued: Requested | null = null;
  let lastFailed = $state.raw<Requested | null>(null);
  let removedMarkup = $state.raw<readonly EditorIssue[]>([]);
  let refusedForMarkup = $state.raw<{
    request: Exclude<Requested, { kind: 'unpublish' }>;
    revision: number;
    issues: readonly EditorIssue[];
  } | null>(null);
  /** True only while the session reloads the page after the editor asked. */
  let reloading = false;
  const autosaveDelay = options.autosaveDelay ?? 1400;

  const issues = $derived(mergeEditorIssues(draftIssues, publishIssues));
  const canOverwrite = $derived.by(() => {
    const current = conflict;
    if (!current || current.request === 'unpublish') return false;
    return current.pair
      ? typeof current.sourceLockVersion === 'number' &&
          typeof current.targetLockVersion === 'number'
      : typeof current.lockVersion === 'number';
  });
  // Edits are unsaved until the server accepts them, whatever became of
  // the latest request: a refused publish or a failed unpublish loses nothing.
  const unsavedChanges = $derived(revision !== savedRevision);
  const canRetry = $derived(
    status === 'error' && lastFailed !== null && !disposed
  );

  const cancelTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const queueSave = (auto: boolean) => {
    if (queued?.kind === 'publish' || queued?.kind === 'unpublish') return;
    if (queued?.kind === 'save' && auto) return;
    queued = { kind: 'save', auto };
  };

  const scheduleAutosave = () => {
    cancelTimer();
    if (autosaveDelay <= 0 || disposed || conflict || held) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (disposed || conflict) return;
      if (busy) {
        queueSave(true);
        return;
      }
      void send({ kind: 'save', auto: true });
    }, autosaveDelay);
  };

  const followUp = () => {
    if (held) return;
    const next = queued;
    queued = null;
    // A save queued behind a request that already stored every edit would
    // only store the same draft again.
    if (next && !(next.kind === 'save' && revision === savedRevision)) {
      void send(next);
      return;
    }
    if (revision !== savedRevision) void send({ kind: 'save' });
  };

  const noteRemovedMarkup = (body: Record<string, unknown>) => {
    const known = removedMarkup.map((issue) => JSON.stringify(issue));
    const added = removedMarkupFromResponse(body).filter(
      (issue) => !known.includes(JSON.stringify(issue))
    );
    if (added.length) removedMarkup = [...removedMarkup, ...added];
  };

  const accept = (
    outcome: Extract<DraftOutcome, { kind: 'saved' }>,
    revisionAtSend: number,
    pair: boolean,
    publishing: boolean
  ) => {
    lockVersion = outcome.lockVersion;
    if (outcome.sourceLockVersion !== undefined)
      sourceLockVersion = outcome.sourceLockVersion;
    savedRevision = revisionAtSend;
    draftIssues = noEditorIssues;
    if (publishing) publishIssues = noEditorIssues;
    refusedForMarkup = null;
    noteRemovedMarkup(outcome.body);
    const current = revision === savedRevision;
    status = current ? 'saved' : 'dirty';
    message = '';
    if (outcome.published) {
      isLive = true;
      hasUnpublishedChanges = false;
    } else if (isLive) {
      hasUnpublishedChanges = true;
    }
    lastFailed = null;
    options.applySaved?.(outcome.body, {
      current,
      published: outcome.published,
      pair
    });
    followUp();
  };

  /**
   * An unpublish changes the publication, not the draft: it neither saves nor
   * resolves draft edits, so their state and issues stay as they were.
   */
  const acceptUnpublish = (
    outcome: Extract<DraftOutcome, { kind: 'saved' }>
  ) => {
    lockVersion = outcome.lockVersion;
    isLive = false;
    hasUnpublishedChanges = false;
    message = '';
    status = revision === savedRevision ? 'saved' : 'dirty';
    options.applyUnpublished?.(outcome.body);
    followUp();
  };

  const refuse = (
    request: Requested,
    outcome: Extract<DraftOutcome, { kind: 'refused' }>,
    pair: boolean,
    revisionAtSend: number
  ) => {
    const split = refusalIssues(outcome.body, request.kind === 'publish', pair);
    draftIssues = split.draft;
    if (split.publish) publishIssues = split.publish;
    refusedForMarkup =
      request.kind !== 'unpublish' &&
      outcome.body.code === 'page.markup_removal_unacknowledged'
        ? {
            request,
            revision: revisionAtSend,
            issues: removedMarkupFromResponse(outcome.body)
          }
        : null;
    status = 'error';
    const refusal = outcome.body.message;
    message =
      typeof refusal === 'string' && refusal.trim()
        ? translateServerText(
            { message: refusal, ...serverTextParts(outcome.body) },
            currentInterfaceLanguage()
          )
        : genericRefusal(request);
    // The server would refuse the same request again: changing the page is
    // the way forward, so a refusal is not retried.
    lastFailed = null;
    queued = null;
  };

  const fail = (request: Requested, text: ServerText) => {
    status = 'error';
    message = translateServerText(text, currentInterfaceLanguage());
    // A publish that was waiting for this request is what the editor asked
    // for last, so "Try again" sends it. An unpublish needs a fresh
    // confirmation and is never retried.
    const waiting = queued;
    lastFailed =
      waiting?.kind === 'publish'
        ? waiting
        : request.kind === 'unpublish'
          ? null
          : request;
    queued = null;
  };

  const enterConflict = (
    request: Requested,
    outcome: Extract<DraftOutcome, { kind: 'conflict' }>
  ) => {
    conflict = { ...outcome.conflict, request: request.kind };
    refusedForMarkup = null;
    status = 'conflict';
    message = translateServerText(outcome, currentInterfaceLanguage());
    cancelTimer();
    queued = null;
    lastFailed = null;
  };

  const send = async (request: Requested): Promise<void> => {
    if (disposed) return;
    cancelTimer();
    queued = null;
    pending = request.kind;
    status = 'saving';
    message = '';
    const revisionAtSend = revision;
    const reviewDecision =
      request.kind === 'publish' ? request.reviewDecision : '';
    const decisions = {
      ...(reviewDecision ? { reviewDecision } : {}),
      ...(request.kind !== 'unpublish' &&
      request.acknowledgedRevision === revisionAtSend
        ? { acknowledgeRemovedMarkup: true }
        : {})
    };
    // A publish chosen for the page pair stays a pair publish even when an
    // earlier save has meanwhile stored the source: "Publish source" must
    // never become a publish of this page alone. A publish of this page
    // alone that meets new source edits on the way publishes only this page;
    // the server then asks for the source to be published first.
    const pair =
      request.kind !== 'unpublish' &&
      options.transport.savePair !== undefined &&
      ((request.kind === 'publish' && request.intent !== undefined) ||
        (options.pairChanged?.() ?? false));
    let outcome: DraftOutcome;
    try {
      if (request.kind === 'unpublish') {
        outcome = await options.transport.unpublish!({
          lockVersion
        });
      } else if (pair) {
        outcome = await options.transport.savePair!({
          intent:
            request.kind === 'publish'
              ? (request.intent ?? 'publish-target')
              : 'save',
          payload: options.pairPayload?.() as PairPayload,
          lockVersions: { source: sourceLockVersion, target: lockVersion },
          ...decisions
        });
      } else {
        outcome = await options.transport.save({
          intent: requestIntent(request),
          payload: options.payload(),
          lockVersion,
          ...decisions
        });
      }
    } catch {
      outcome = {
        kind: 'failed',
        message: translateInterfaceText(
          commonText,
          currentInterfaceLanguage(),
          'serverUnreachable'
        )
      };
    }
    if (disposed) return;
    pending = null;
    if (outcome.kind === 'saved') {
      if (request.kind === 'unpublish') acceptUnpublish(outcome);
      else accept(outcome, revisionAtSend, pair, request.kind === 'publish');
    } else if (outcome.kind === 'refused') {
      refuse(request, outcome, pair, revisionAtSend);
    } else if (outcome.kind === 'conflict') {
      enterConflict(request, outcome);
    } else {
      fail(request, outcome);
    }
  };

  const session: DraftSession = {
    get status() {
      return status;
    },
    get pending() {
      return pending;
    },
    get message() {
      return message;
    },
    get lockVersion() {
      return lockVersion;
    },
    get sourceLockVersion() {
      return sourceLockVersion;
    },
    get conflict() {
      return conflict;
    },
    get canOverwrite() {
      return canOverwrite;
    },
    get draftIssues() {
      return draftIssues;
    },
    get publishIssues() {
      return publishIssues;
    },
    get issues() {
      return issues;
    },
    get removedMarkup() {
      return removedMarkup;
    },
    get markupRefusal() {
      return refusedForMarkup
        ? {
            request: refusedForMarkup.request.kind,
            issues: refusedForMarkup.issues
          }
        : null;
    },
    get isLive() {
      return isLive;
    },
    get hasUnpublishedChanges() {
      return hasUnpublishedChanges;
    },
    get busy() {
      return busy;
    },
    get unsavedChanges() {
      return unsavedChanges;
    },
    get canRetry() {
      return canRetry;
    },
    get disposed() {
      return disposed;
    },
    markChanged() {
      if (disposed) return;
      revision += 1;
      if (conflict) return;
      status = 'dirty';
      if (busy) {
        queueSave(true);
        return;
      }
      scheduleAutosave();
    },
    save() {
      if (disposed || conflict) return;
      cancelTimer();
      if (busy) {
        queueSave(false);
        return;
      }
      void send({ kind: 'save' });
    },
    publish(publishOptions = {}) {
      if (disposed || conflict) return;
      cancelTimer();
      const request: Requested = {
        kind: 'publish',
        ...(publishOptions.intent !== undefined
          ? { intent: publishOptions.intent }
          : {}),
        reviewDecision: publishOptions.reviewDecision ?? ''
      };
      if (busy) {
        queued = request;
        return;
      }
      void send(request);
    },
    unpublish() {
      if (disposed || conflict) return;
      if (!options.transport.unpublish)
        throw new Error('This draft session has no unpublish transport.');
      cancelTimer();
      if (busy) {
        queued = { kind: 'unpublish' };
        return;
      }
      void send({ kind: 'unpublish' });
    },
    overwrite() {
      const current = conflict;
      if (disposed || !current || !canOverwrite) return;
      if (current.pair) {
        sourceLockVersion = current.sourceLockVersion as number;
        lockVersion = current.targetLockVersion as number;
      } else {
        lockVersion = current.lockVersion as number;
      }
      conflict = null;
      status = 'dirty';
      session.save();
    },
    dismissRemovedMarkup() {
      removedMarkup = [];
    },
    acceptMarkupRemoval() {
      const refused = refusedForMarkup;
      if (disposed || conflict || busy || !refused) return;
      void send({
        ...refused.request,
        acknowledgedRevision: refused.revision
      });
    },
    loadNewer() {
      if (disposed) return;
      // The editor has already asked about discarding the edits, so the
      // reload must not meet the unload prompt too. Should the page stay,
      // the session carries on as it was.
      reloading = true;
      try {
        (options.reload ?? reloadPage)();
      } finally {
        reloading = false;
      }
    },
    retry() {
      const request = lastFailed;
      if (disposed || conflict || !request) return;
      if (busy) {
        queued = request;
        return;
      }
      void send(request);
    },
    leaveRequiresConfirmation() {
      return unsavedChanges && !disposed && !reloading;
    },
    hold() {
      held = true;
      cancelTimer();
      if (queued?.kind === 'save' && queued.auto) queued = null;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        held = false;
        if (!disposed && !busy && revision !== savedRevision)
          scheduleAutosave();
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelTimer();
      queued = null;
      lastFailed = null;
    }
  };

  const initial = options.initial;
  if (initial) {
    const request = requested(initial.request);
    const outcome = initial.outcome;
    // A refused or conflicting draft is shown as it was submitted, which the
    // server has not stored.
    const editedDraft = request.kind !== 'unpublish';
    if (outcome.kind === 'saved') {
      status = 'saved';
      noteRemovedMarkup(outcome.body);
    } else if (outcome.kind === 'refused') {
      if (editedDraft) revision = 1;
      // The page came back with the refused draft in it.
      refuse(request, outcome, false, 1);
    } else if (outcome.kind === 'conflict') {
      if (editedDraft) revision = 1;
      enterConflict(request, outcome);
    } else {
      if (editedDraft) revision = 1;
      fail(request, outcome);
    }
  }

  return session;
}

export interface DraftLeaveGuardOptions {
  readonly beforeNavigate: (
    callback: (navigation: BeforeNavigate) => void
  ) => void | (() => void);
  readonly message: string;
  readonly confirm?: (text: string) => boolean;
}

/**
 * Registers the navigation and page-unload confirmations for a session. Call
 * during component initialisation with SvelteKit's `beforeNavigate`.
 */
export function installDraftLeaveGuard(
  session: Pick<DraftSession, 'leaveRequiresConfirmation'>,
  options: DraftLeaveGuardOptions
): void {
  const confirm = options.confirm ?? ((text: string) => window.confirm(text));
  // A confirmed navigation that reloads the document must not meet the
  // browser's own unload prompt as well. The confirmation covers one unload:
  // if the page stays (a download, an empty response, Stop), the next one
  // asks again.
  let unloadConfirmed = false;
  options.beforeNavigate((navigation) => {
    if (navigation.type === 'leave') return;
    if (!session.leaveRequiresConfirmation()) return;
    if (!confirm(options.message)) {
      navigation.cancel();
      return;
    }
    if (navigation.willUnload) unloadConfirmed = true;
  });
  $effect(() => {
    // Listening only while edits are unsaved keeps the page eligible for the
    // browser's back/forward cache.
    if (!session.leaveRequiresConfirmation()) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (unloadConfirmed) {
        unloadConfirmed = false;
        return;
      }
      // The answer can change without an update, as while the session
      // reloads the page itself, so it is read again here.
      if (!session.leaveRequiresConfirmation()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  });
}
