/**
 * Remove only the named policy-version CHECK and normalize MySQL's ASCII
 * string-introducer reserialization for an exact policy-table DDL comparison.
 *
 * @param {string} definition
 * @returns {string}
 */
export function normalizePolicyTableDefinitionForComparison(definition) {
  return normalizeAsciiStringIntroducers(
    withoutNamedPolicyVersionCheck(definition)
  );
}

function withoutNamedPolicyVersionCheck(definition) {
  const marker =
    /CONSTRAINT\s+`?booking_reservation_policies_snapshot_version_ck`?\s+CHECK\s*/iu;
  const match = marker.exec(definition);
  if (!match)
    throw new Error(
      'Booking policy version CHECK is absent from SHOW CREATE TABLE.'
    );
  const open = definition.indexOf('(', match.index + match[0].length);
  if (open < 0)
    throw new Error('Booking policy version CHECK has no opening parenthesis.');
  let depth = 0;
  let quote;
  let close = -1;
  for (let index = open; index < definition.length; index += 1) {
    const character = definition[index];
    if (quote) {
      if (character === '\\') {
        index += 1;
      } else if (character === quote) {
        if (definition[index + 1] === quote) index += 1;
        else quote = undefined;
      }
      continue;
    }
    if (character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '(') depth += 1;
    else if (character === ')') {
      depth -= 1;
      if (depth === 0) {
        close = index + 1;
        break;
      }
    }
  }
  if (close < 0)
    throw new Error('Booking policy version CHECK has unbalanced parentheses.');
  const previousComma = definition.lastIndexOf(',', match.index);
  let start = previousComma;
  let end = close;
  if (start < 0) {
    start = match.index;
    if (definition.slice(end).trimStart().startsWith(',')) {
      end += definition.slice(end).indexOf(',') + 1;
    }
  }
  return `${definition.slice(0, start)}${definition.slice(end)}`;
}

function normalizeAsciiStringIntroducers(definition) {
  let normalized = '';
  for (let index = 0; index < definition.length;) {
    const character = definition[index];
    if (character === "'" || character === '"' || character === '`') {
      const end = quotedTextEnd(definition, index, character);
      normalized += definition.slice(index, end);
      index = end;
      continue;
    }
    if (
      (character === '#' ||
        (character === '-' && definition[index + 1] === '-')) &&
      !isCommentTerminator(character, definition, index)
    ) {
      const end = lineCommentEnd(definition, index);
      normalized += definition.slice(index, end);
      index = end;
      continue;
    }
    if (character === '/' && definition[index + 1] === '*') {
      const end = blockCommentEnd(definition, index);
      normalized += definition.slice(index, end);
      index = end;
      continue;
    }

    const previous = definition[index - 1];
    const hasTokenBoundary =
      index === 0 || !/[A-Za-z0-9_$]/u.test(previous ?? '');
    const introducer = definition.startsWith('_utf8mb4', index)
      ? '_utf8mb4'
      : definition.startsWith('_ascii', index)
        ? '_ascii'
        : undefined;
    if (
      hasTokenBoundary &&
      introducer &&
      definition[index + introducer.length] === "'"
    ) {
      const literalEnd = singleQuotedLiteralEnd(
        definition,
        index + introducer.length
      );
      if (
        literalEnd &&
        literalIsAscii(definition, index + introducer.length, literalEnd)
      ) {
        normalized += `_ascii${definition.slice(index + introducer.length, literalEnd)}`;
        index = literalEnd;
        continue;
      }
    }

    normalized += character;
    index += 1;
  }
  return normalized;
}

function isCommentTerminator(character, source, index) {
  return (
    character === '-' &&
    source[index + 1] === '-' &&
    index + 2 < source.length &&
    !/\s/u.test(source[index + 2])
  );
}

function lineCommentEnd(source, start) {
  let end = start;
  while (end < source.length && source[end] !== '\n' && source[end] !== '\r') {
    end += 1;
  }
  return end;
}

function blockCommentEnd(source, start) {
  const close = source.indexOf('*/', start + 2);
  return close < 0 ? source.length : close + 2;
}

function quotedTextEnd(source, start, quote) {
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === '\\') {
      index += 1;
    } else if (source[index] === quote) {
      if (source[index + 1] === quote) index += 1;
      else return index + 1;
    }
  }
  return source.length;
}

function singleQuotedLiteralEnd(source, start) {
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === '\\') {
      index += 1;
    } else if (source[index] === "'") {
      if (source[index + 1] === "'") index += 1;
      else return index + 1;
    }
  }
  return undefined;
}

function literalIsAscii(source, start, end) {
  for (let index = start; index < end; index += 1) {
    if (source.charCodeAt(index) > 0x7f) return false;
  }
  return true;
}
