import { createHash } from 'node:crypto';

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const CANONICAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BASELINE_KEYS = [
  'schemaVersion',
  'tool',
  'version',
  'owner',
  'reason',
  'createdAt',
  'reviewBy',
  'removalCondition',
  'entries'
];
const ENTRY_KEYS = ['fingerprint', 'path', 'rule', 'message', 'count'];

/**
 * @typedef {{tool: string, path: string, rule: string, message: string, line?: number, column?: number}} Finding
 * @typedef {{tool: string, path: string, rule: string, message: string, line?: unknown, column?: unknown}} FindingIdentity
 * @typedef {Finding & {fingerprint: string}} FingerprintedFinding
 * @typedef {{fingerprint: string, path: string, rule: string, message: string, count: number}} BaselineEntry
 * @typedef {{schemaVersion: 1, tool: string, version: string, owner: string, reason: string, createdAt: string, reviewBy: string, removalCondition: string, entries: BaselineEntry[]}} FindingBaseline
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Paths in a baseline are repository-relative POSIX paths. Reject alternate
 * separators, absolute/drive paths, and dot segments rather than attempting
 * to reinterpret caller input.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
function isSafeRelativePath(value) {
  if (
    !isNonEmptyString(value) ||
    value.startsWith('/') ||
    value.includes('\\') ||
    value.includes('\0') ||
    /^[a-zA-Z]:/.test(value)
  ) {
    return false;
  }

  return value
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isCanonicalDate(value) {
  if (typeof value !== 'string' || !CANONICAL_DATE_PATTERN.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/**
 * @param {unknown} finding
 * @returns {finding is FindingIdentity}
 */
function hasFindingIdentity(finding) {
  return (
    isRecord(finding) &&
    isNonEmptyString(finding.tool) &&
    isSafeRelativePath(finding.path) &&
    isNonEmptyString(finding.rule) &&
    isNonEmptyString(finding.message)
  );
}

/**
 * @param {unknown} finding
 * @returns {asserts finding is FindingIdentity}
 */
function assertFindingIdentity(finding) {
  if (!isRecord(finding)) {
    throw new TypeError('finding must be an object');
  }
  if (!isNonEmptyString(finding.tool)) {
    throw new TypeError('finding.tool must be a non-empty string');
  }
  if (!isSafeRelativePath(finding.path)) {
    throw new TypeError('finding.path must be a safe relative POSIX path');
  }
  if (!isNonEmptyString(finding.rule)) {
    throw new TypeError('finding.rule must be a non-empty string');
  }
  if (!isNonEmptyString(finding.message)) {
    throw new TypeError('finding.message must be a non-empty string');
  }
}

/**
 * @param {unknown} finding
 * @param {unknown} context
 * @returns {asserts finding is FindingIdentity}
 */
function assertFindingAndContext(finding, context) {
  assertFindingIdentity(finding);
  if (typeof context !== 'string') {
    throw new TypeError('context must be a string');
  }
}

/**
 * Fingerprint the stable diagnostic identity and bounded source context.
 * Line and column locations are deliberately excluded so moving an unchanged
 * finding does not change its fingerprint.
 *
 * @param {Finding} finding
 * @param {string} [context]
 * @returns {string}
 */
export function fingerprintFinding(finding, context = '') {
  assertFindingAndContext(finding, context);
  const normalizedContext = context
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n');
  const canonicalTuple = [
    finding.tool,
    finding.path,
    finding.rule,
    finding.message,
    normalizedContext
  ];

  return createHash('sha256')
    .update(JSON.stringify(canonicalTuple))
    .digest('hex');
}

/**
 * @param {unknown} baseline
 * @param {string} tool
 * @param {string} version
 * @param {string} today
 * @returns {string[]}
 */
function validateBaseline(baseline, tool, version, today) {
  const errors = [];
  if (!isRecord(baseline)) {
    return ['baseline must be null or an object'];
  }

  const allowedKeys = new Set(BASELINE_KEYS);
  for (const key of Object.keys(baseline)) {
    if (!allowedKeys.has(key))
      errors.push(`baseline has unexpected field: ${key}`);
  }
  for (const key of BASELINE_KEYS) {
    if (!Object.hasOwn(baseline, key))
      errors.push(`baseline is missing field: ${key}`);
  }

  if (baseline.schemaVersion !== 1)
    errors.push('baseline.schemaVersion must be 1');
  if (!isNonEmptyString(baseline.tool))
    errors.push('baseline.tool must be a non-empty string');
  if (!isNonEmptyString(baseline.version))
    errors.push('baseline.version must be a non-empty string');
  if (!isNonEmptyString(baseline.owner))
    errors.push('baseline.owner must be a non-empty string');
  if (!isNonEmptyString(baseline.reason))
    errors.push('baseline.reason must be a non-empty string');
  if (!isNonEmptyString(baseline.removalCondition)) {
    errors.push('baseline.removalCondition must be a non-empty string');
  }
  if (!isCanonicalDate(baseline.createdAt)) {
    errors.push('baseline.createdAt must be a canonical YYYY-MM-DD date');
  }
  if (!isCanonicalDate(baseline.reviewBy)) {
    errors.push('baseline.reviewBy must be a canonical YYYY-MM-DD date');
  }
  if (
    isCanonicalDate(baseline.createdAt) &&
    isCanonicalDate(baseline.reviewBy) &&
    baseline.createdAt > baseline.reviewBy
  ) {
    errors.push('baseline.createdAt must be on or before baseline.reviewBy');
  }
  if (isNonEmptyString(baseline.tool) && baseline.tool !== tool) {
    errors.push(
      `baseline tool ${baseline.tool} does not match current tool ${tool}`
    );
  }
  if (isNonEmptyString(baseline.version) && baseline.version !== version) {
    errors.push(
      `baseline version ${baseline.version} does not match current version ${version}`
    );
  }
  // An empty baseline accepts no finding, so it has nothing left to review.
  const acceptsFindings =
    Array.isArray(baseline.entries) && baseline.entries.length > 0;
  if (
    acceptsFindings &&
    isCanonicalDate(baseline.reviewBy) &&
    today > baseline.reviewBy
  ) {
    errors.push(`baseline review date ${baseline.reviewBy} has expired`);
  }
  if (isCanonicalDate(baseline.createdAt) && today < baseline.createdAt) {
    errors.push(`baseline is not active until ${baseline.createdAt}`);
  }

  if (!Array.isArray(baseline.entries)) {
    errors.push('baseline.entries must be an array');
    return errors;
  }

  const fingerprints = new Set();
  baseline.entries.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`baseline.entries[${index}] must be an object`);
      return;
    }

    const allowedEntryKeys = new Set(ENTRY_KEYS);
    for (const key of Object.keys(entry)) {
      if (!allowedEntryKeys.has(key)) {
        errors.push(`baseline.entries[${index}] has unexpected field: ${key}`);
      }
    }
    for (const key of ENTRY_KEYS) {
      if (!Object.hasOwn(entry, key)) {
        errors.push(`baseline.entries[${index}] is missing field: ${key}`);
      }
    }
    if (
      typeof entry.fingerprint !== 'string' ||
      !SHA256_PATTERN.test(entry.fingerprint)
    ) {
      errors.push(
        `baseline.entries[${index}].fingerprint must be a lowercase SHA-256 hex digest`
      );
    } else if (fingerprints.has(entry.fingerprint)) {
      errors.push(
        `baseline.entries has duplicate fingerprint: ${entry.fingerprint}`
      );
    } else {
      fingerprints.add(entry.fingerprint);
    }
    if (!isSafeRelativePath(entry.path)) {
      errors.push(
        `baseline.entries[${index}].path must be a safe relative POSIX path`
      );
    }
    if (!isNonEmptyString(entry.rule)) {
      errors.push(`baseline.entries[${index}].rule must be a non-empty string`);
    }
    if (!isNonEmptyString(entry.message)) {
      errors.push(
        `baseline.entries[${index}].message must be a non-empty string`
      );
    }
    if (!Number.isSafeInteger(entry.count) || entry.count <= 0) {
      errors.push(
        `baseline.entries[${index}].count must be a positive safe integer`
      );
    }
  });

  return errors;
}

/**
 * Compare current fingerprinted findings against one tool/version baseline.
 * A finding is accepted only when fingerprint, path, rule, and message all
 * match an entry with remaining count. Any invalid baseline fails closed.
 *
 * @param {FingerprintedFinding[]} findings
 * @param {FindingBaseline | null} baseline
 * @param {{tool: string, version: string, today: string}} options
 * @returns {{ok: boolean, accepted: FingerprintedFinding[], newFindings: FingerprintedFinding[], staleEntries: BaselineEntry[], errors: string[]}}
 */
export function compareBaseline(findings, baseline, options) {
  /** @type {string[]} */
  const errors = [];
  /** @type {FingerprintedFinding[]} */
  const accepted = [];
  /** @type {FingerprintedFinding[]} */
  const newFindings = [];
  /** @type {BaselineEntry[]} */
  const staleEntries = [];

  if (!Array.isArray(findings)) errors.push('findings must be an array');
  if (!isRecord(options)) errors.push('options must be an object');
  const tool = isRecord(options) ? options.tool : undefined;
  const version = isRecord(options) ? options.version : undefined;
  const today = isRecord(options) ? options.today : undefined;
  if (!isNonEmptyString(tool))
    errors.push('options.tool must be a non-empty string');
  if (!isNonEmptyString(version))
    errors.push('options.version must be a non-empty string');
  if (!isCanonicalDate(today))
    errors.push('options.today must be a canonical YYYY-MM-DD date');

  const currentFindings = Array.isArray(findings) ? findings : [];
  if (
    baseline !== null &&
    isNonEmptyString(tool) &&
    isNonEmptyString(version) &&
    isCanonicalDate(today)
  ) {
    errors.push(...validateBaseline(baseline, tool, version, today));
  } else if (
    baseline !== null &&
    baseline !== undefined &&
    !isRecord(baseline)
  ) {
    errors.push('baseline must be null or an object');
  } else if (baseline === undefined) {
    errors.push('baseline must be null or an object');
  }

  const baselineValid = errors.length === 0 && baseline !== null;
  /** @type {Map<string, BaselineEntry>} */
  const remaining = new Map();
  if (baselineValid && isRecord(baseline)) {
    for (const entry of baseline.entries) {
      remaining.set(entry.fingerprint, { ...entry });
    }
  }

  for (const item of currentFindings) {
    const finding = isRecord(item) ? { ...item } : item;
    const validIdentity = hasFindingIdentity(item);
    const fingerprint = isRecord(item) ? item.fingerprint : undefined;
    const validFingerprint =
      typeof fingerprint === 'string' && SHA256_PATTERN.test(fingerprint);

    if (!validIdentity)
      errors.push(
        'current finding has an invalid tool/path/rule/message identity'
      );
    if (!validFingerprint)
      errors.push(
        'current finding fingerprint must be a lowercase SHA-256 hex digest'
      );
    if (validIdentity && isNonEmptyString(tool) && item.tool !== tool) {
      errors.push(
        `current finding tool ${item.tool} does not match options.tool ${tool}`
      );
    }
    if (!validIdentity || !validFingerprint || !baselineValid) {
      newFindings.push(/** @type {FingerprintedFinding} */ (finding));
      continue;
    }

    const entry = remaining.get(fingerprint);
    if (!entry) {
      newFindings.push(/** @type {FingerprintedFinding} */ (finding));
      continue;
    }
    if (
      entry.path !== item.path ||
      entry.rule !== item.rule ||
      entry.message !== item.message
    ) {
      errors.push(
        `current finding identity does not match baseline entry ${fingerprint}`
      );
      newFindings.push(/** @type {FingerprintedFinding} */ (finding));
      continue;
    }
    if (entry.count <= 0) {
      newFindings.push(/** @type {FingerprintedFinding} */ (finding));
      continue;
    }

    entry.count -= 1;
    accepted.push(/** @type {FingerprintedFinding} */ (finding));
  }

  if (baselineValid) {
    for (const entry of remaining.values()) {
      if (entry.count > 0) staleEntries.push({ ...entry });
    }
  }

  return {
    ok:
      errors.length === 0 &&
      newFindings.length === 0 &&
      staleEntries.length === 0,
    accepted,
    newFindings,
    staleEntries,
    errors
  };
}

/**
 * Create a deterministic baseline by grouping equal diagnostic fingerprints.
 * This function constructs data only; it never writes or auto-accepts it.
 *
 * @param {FingerprintedFinding[]} findings
 * @param {{tool: string, version: string, owner: string, reason: string, createdAt: string, reviewBy: string, removalCondition: string}} options
 * @returns {FindingBaseline}
 */
export function createBaseline(findings, options) {
  if (!Array.isArray(findings))
    throw new TypeError('findings must be an array');
  if (!isRecord(options)) throw new TypeError('options must be an object');

  for (const field of [
    'tool',
    'version',
    'owner',
    'reason',
    'removalCondition'
  ]) {
    if (!isNonEmptyString(options[field])) {
      throw new TypeError(`options.${field} must be a non-empty string`);
    }
  }
  if (!isCanonicalDate(options.createdAt)) {
    throw new TypeError(
      'options.createdAt must be a canonical YYYY-MM-DD date'
    );
  }
  if (!isCanonicalDate(options.reviewBy)) {
    throw new TypeError('options.reviewBy must be a canonical YYYY-MM-DD date');
  }
  if (options.createdAt > options.reviewBy) {
    throw new TypeError(
      'options.createdAt must be on or before options.reviewBy'
    );
  }

  /** @type {Map<string, BaselineEntry>} */
  const grouped = new Map();
  for (const finding of findings) {
    assertFindingIdentity(finding);
    if (finding.tool !== options.tool) {
      throw new TypeError(
        `finding tool ${finding.tool} does not match options.tool ${options.tool}`
      );
    }
    if (
      typeof finding.fingerprint !== 'string' ||
      !SHA256_PATTERN.test(finding.fingerprint)
    ) {
      throw new TypeError(
        'finding.fingerprint must be a lowercase SHA-256 hex digest'
      );
    }

    const existing = grouped.get(finding.fingerprint);
    if (existing) {
      if (
        existing.path !== finding.path ||
        existing.rule !== finding.rule ||
        existing.message !== finding.message
      ) {
        throw new TypeError(
          `duplicate fingerprint has inconsistent finding identity: ${finding.fingerprint}`
        );
      }
      if (existing.count === Number.MAX_SAFE_INTEGER) {
        throw new TypeError(
          `finding count exceeds the safe integer range: ${finding.fingerprint}`
        );
      }
      existing.count += 1;
    } else {
      grouped.set(finding.fingerprint, {
        fingerprint: finding.fingerprint,
        path: finding.path,
        rule: finding.rule,
        message: finding.message,
        count: 1
      });
    }
  }

  const entries = [...grouped.values()].sort((left, right) =>
    left.fingerprint.localeCompare(right.fingerprint)
  );

  return {
    schemaVersion: 1,
    tool: options.tool,
    version: options.version,
    owner: options.owner,
    reason: options.reason,
    createdAt: options.createdAt,
    reviewBy: options.reviewBy,
    removalCondition: options.removalCondition,
    entries
  };
}
