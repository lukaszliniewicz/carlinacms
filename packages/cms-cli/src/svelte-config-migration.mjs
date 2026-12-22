/**
 * Moves a SvelteKit 3 site's `svelte.config.js` options into the
 * `sveltekit({...})` call of its `vite.config.ts`. SvelteKit 3 refuses a
 * `svelte.config.js`, but the move is only mechanical for a plain object
 * literal: spreads, computed keys, local values and a config built by code are
 * refused, with the reason, instead of guessed.
 */

const identifier = /^[A-Za-z_$][\w$]*$/u;

class ConfigError extends Error {}

function fail(reason) {
  throw new ConfigError(reason);
}

/** The index after the string or template literal that starts at `index`. */
function skipString(source, index) {
  const quote = source[index];
  let cursor = index + 1;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      cursor += 2;
      continue;
    }
    if (quote === '`' && character === '$' && source[cursor + 1] === '{') {
      cursor = skipBalanced(source, cursor + 1, '{', '}');
      continue;
    }
    if (character === quote) return cursor + 1;
    cursor += 1;
  }
  return fail(`has an unterminated ${quote === '`' ? 'template' : 'string'}`);
}

/** The index after the comment at `index`, or `index` when there is none. */
function skipComment(source, index) {
  if (source[index] === '/' && source[index + 1] === '/') {
    const end = source.indexOf('\n', index);
    return end === -1 ? source.length : end;
  }
  if (source[index] === '/' && source[index + 1] === '*') {
    const end = source.indexOf('*/', index + 2);
    if (end === -1) return fail('has an unterminated comment');
    return end + 2;
  }
  return index;
}

function skipSpace(source, index) {
  for (;;) {
    while (index < source.length && /\s/u.test(source[index])) index += 1;
    const next = skipComment(source, index);
    if (next === index) return index;
    index = next;
  }
}

/** The index after the bracket that opens at `index`. */
function skipBalanced(source, index, open, close) {
  let depth = 0;
  let cursor = index;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === "'" || character === '"' || character === '`') {
      cursor = skipString(source, cursor);
      continue;
    }
    const afterComment = skipComment(source, cursor);
    if (afterComment !== cursor) {
      cursor = afterComment;
      continue;
    }
    if (character === open) depth += 1;
    else if (character === close) {
      depth -= 1;
      if (depth === 0) return cursor + 1;
    }
    cursor += 1;
  }
  return fail(`has an unbalanced ${open}${close}`);
}

/**
 * A template literal at `index` with its text blanked and the code of its
 * `${...}` substitutions kept, offsets kept, and the index after it.
 */
function blankTemplate(source, index) {
  let result = ' ';
  let cursor = index + 1;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      result += source.slice(cursor, cursor + 2).replace(/[^\n]/g, ' ');
      cursor += 2;
      continue;
    }
    if (character === '$' && source[cursor + 1] === '{') {
      const end = skipBalanced(source, cursor + 1, '{', '}');
      result += `  ${codeOnly(source.slice(cursor + 2, end - 1))} `;
      cursor = end;
      continue;
    }
    if (character === '`') return { text: `${result} `, end: cursor + 1 };
    result += character === '\n' ? '\n' : ' ';
    cursor += 1;
  }
  return fail('has an unterminated template');
}

/** The source with comments blanked and strings kept, offsets kept. */
export function withoutComments(source) {
  let result = '';
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === "'" || character === '"' || character === '`') {
      const end = skipString(source, index);
      result += source.slice(index, end);
      index = end;
      continue;
    }
    const afterComment = skipComment(source, index);
    if (afterComment !== index) {
      result += source.slice(index, afterComment).replace(/[^\n]/g, ' ');
      index = afterComment;
      continue;
    }
    result += character;
    index += 1;
  }
  return result;
}

/**
 * `text` followed by a comma placed after its last code, so a trailing
 * comment keeps the comment and not the comma. A text that already ends in a
 * comma is returned as it is.
 */
function withComma(text) {
  const code = withoutComments(text).trimEnd();
  if (code.endsWith(',')) return text;
  return `${text.slice(0, code.length)},${text.slice(code.length)}`;
}

/**
 * Whether `text` holds a string that spans lines: a template literal, or a
 * quoted string continued with a backslash. Re-indenting would change either.
 */
function hasMultilineString(text) {
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === "'" || character === '"' || character === '`') {
      const end = skipString(text, index);
      if (text.slice(index, end).includes('\n')) {
        return true;
      }
      index = end;
      continue;
    }
    index = Math.max(index + 1, skipComment(text, index));
  }
  return false;
}

/**
 * The source with comments and string contents blanked, offsets kept. The
 * code inside a template's substitutions stays, since it can use an import.
 * Blanking goes by UTF-16 code unit, without the `u` flag, so an emoji keeps
 * the two offsets it takes in the source.
 */
function codeOnly(source) {
  let result = '';
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === '`') {
      const template = blankTemplate(source, index);
      result += template.text;
      index = template.end;
      continue;
    }
    if (character === "'" || character === '"') {
      const end = skipString(source, index);
      result += source.slice(index, end).replace(/[^\n]/g, ' ');
      index = end;
      continue;
    }
    const afterComment = skipComment(source, index);
    if (afterComment !== index) {
      result += source.slice(index, afterComment).replace(/[^\n]/g, ' ');
      index = afterComment;
      continue;
    }
    result += character;
    index += 1;
  }
  return result;
}

/** The end of the statement that starts at `index`: its semicolon or line. */
function statementEnd(source, index) {
  let depth = 0;
  let cursor = index;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === "'" || character === '"' || character === '`') {
      cursor = skipString(source, cursor);
      continue;
    }
    const afterComment = skipComment(source, cursor);
    if (afterComment !== cursor) {
      cursor = afterComment;
      continue;
    }
    if ('{[('.includes(character)) depth += 1;
    else if ('}])'.includes(character)) depth -= 1;
    else if (character === ';' && depth === 0) return cursor + 1;
    else if (character === '\n' && depth === 0) {
      const text = withoutComments(source.slice(index, cursor));
      if (
        /from\s*['"][^'"]+['"]\s*$/u.test(text) ||
        /^\s*import\s*['"]/u.test(text)
      ) {
        return cursor;
      }
    }
    cursor += 1;
  }
  return cursor;
}

/**
 * The file's imports and its default-exported object literal, or the reason it
 * is not the plain shape this migration moves.
 */
function parseSvelteConfig(source) {
  const imports = [];
  let object;
  let index = 0;
  for (;;) {
    index = skipSpace(source, index);
    if (index >= source.length) break;
    if (
      source.startsWith('import', index) &&
      !/[\w$]/u.test(source[index + 'import'.length] ?? '')
    ) {
      const end = statementEnd(source, index);
      imports.push(source.slice(index, end).trim());
      index = end;
      continue;
    }
    if (/^export\s+default\b/u.test(source.slice(index))) {
      if (object) fail('has more than one default export');
      let cursor = skipSpace(source, index + 'export'.length);
      cursor = skipSpace(source, cursor + 'default'.length);
      if (source[cursor] !== '{') {
        fail('does not export an object literal');
      }
      const end = skipBalanced(source, cursor, '{', '}');
      object = { open: cursor, end };
      cursor = skipSpace(source, end);
      if (source[cursor] === ';') cursor += 1;
      else if (/^(?:satisfies|as)\b/u.test(source.slice(cursor))) {
        cursor = statementEnd(source, cursor);
      }
      index = cursor;
      continue;
    }
    fail('has statements besides imports and the default export');
  }
  if (!object) fail('has no default export');
  return { imports, object };
}

/** The top-level properties of the object that opens at `open`, as text. */
function objectProperties(source, open) {
  const end = skipBalanced(source, open, '{', '}');
  const body = source.slice(open + 1, end - 1);
  const parts = [];
  let start = 0;
  let depth = 0;
  let cursor = 0;
  while (cursor < body.length) {
    const character = body[cursor];
    if (character === "'" || character === '"' || character === '`') {
      cursor = skipString(body, cursor);
      continue;
    }
    const afterComment = skipComment(body, cursor);
    if (afterComment !== cursor) {
      cursor = afterComment;
      continue;
    }
    if ('{[('.includes(character)) depth += 1;
    else if ('}])'.includes(character)) depth -= 1;
    else if (character === ',' && depth === 0) {
      parts.push(body.slice(start, cursor));
      start = cursor + 1;
    }
    cursor += 1;
  }
  parts.push(body.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The index of the first colon outside brackets, or -1. */
function topLevelColon(text) {
  let depth = 0;
  let cursor = 0;
  while (cursor < text.length) {
    const character = text[cursor];
    if (character === "'" || character === '"' || character === '`') {
      cursor = skipString(text, cursor);
      continue;
    }
    if ('{[('.includes(character)) depth += 1;
    else if ('}])'.includes(character)) depth -= 1;
    else if (character === ':' && depth === 0) return cursor;
    cursor += 1;
  }
  return -1;
}

/** One `key: value` property, or the reason it is not one. */
function parseProperty(text) {
  if (text.startsWith('...')) fail('uses spread syntax');
  const colon = topLevelColon(text);
  if (colon === -1) {
    fail(`has the property "${text}", which is not a key: value pair`);
  }
  const rawKey = text.slice(0, colon).trim();
  if (rawKey.startsWith('[')) fail('uses a computed key');
  const key = rawKey.replace(/^(['"])(.*)\1$/u, '$2');
  if (!identifier.test(key)) {
    fail(`has the key "${rawKey}", which is not a plain name`);
  }
  return { key, value: text.slice(colon + 1).trim() };
}

/** `text` re-indented so its least-indented line starts at `indent`. */
function indentBlock(text, indent) {
  const lines = text.split('\n');
  const widths = lines
    .filter((line) => line.trim())
    .map((line) => line.match(/^\s*/u)[0].length);
  const common = widths.length ? Math.min(...widths) : 0;
  return lines
    .map((line) => (line.trim() ? indent + line.slice(common) : ''))
    .join('\n');
}

/** A value whose continuation lines follow the key's indentation. */
function indentValue(value, indent) {
  const lines = value.split('\n');
  if (lines.length === 1) return value;
  const widths = lines
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => line.match(/^\s*/u)[0].length);
  const base = widths.length ? Math.min(...widths) : 0;
  const continuation = lines
    .slice(1)
    .map((line) =>
      line.trim()
        ? indent +
          ' '.repeat(Math.max(0, line.match(/^\s*/u)[0].length - base)) +
          line.trimStart()
        : ''
    );
  return [lines[0], ...continuation].join('\n');
}

/** The local names an import declaration binds. */
function importBindings(declaration) {
  const source = withoutComments(declaration).replace(
    /^import\s+(?:type\s+)?/u,
    ''
  );
  const names = [];
  const from = source.match(/^([\s\S]*?)\s*from\s*['"]/u);
  if (!from) return names;
  const clause = from[1].trim();
  const braces = /\{([\s\S]*)\}/u.exec(clause);
  if (braces) {
    for (const entry of braces[1].split(',')) {
      const name = entry.trim().replace(/^type\s+/u, '');
      if (!name) continue;
      names.push(
        name
          .split(/\s+as\s+/u)
          .at(-1)
          .trim()
      );
    }
  }
  const namespace = /\*\s+as\s+([\w$]+)/u.exec(clause);
  if (namespace) names.push(namespace[1]);
  const defaultName = clause.match(/^([\w$]+)/u);
  if (defaultName && !clause.startsWith('*')) names.push(defaultName[1]);
  return names;
}

/** The import declarations of a source, from its start. */
function leadingImports(source) {
  const imports = [];
  let index = 0;
  for (;;) {
    index = skipSpace(source, index);
    if (
      !source.startsWith('import', index) ||
      /[\w$]/u.test(source[index + 'import'.length] ?? '')
    ) {
      return imports;
    }
    const end = statementEnd(source, index);
    imports.push({ start: index, end, text: source.slice(index, end) });
    index = end;
  }
}

/**
 * The options moved from a SvelteKit 3 site's `svelte.config.js` into
 * `sveltekit({...})` in `vite.config.ts`, or a refusal with its reason.
 *
 * @param {{ svelteConfig: string, viteConfig: string }} input
 * @returns {{ status: 'move', viteConfig: string, options: string[] } | { status: 'refused', reason: string }}
 */
export function planSvelteConfigMove({ svelteConfig, viteConfig }) {
  let parsed;
  try {
    parsed = parseSvelteConfig(svelteConfig);
  } catch (cause) {
    if (!(cause instanceof ConfigError)) throw cause;
    return { status: 'refused', reason: `svelte.config.js ${cause.message}` };
  }

  const moved = [];
  try {
    for (const text of objectProperties(svelteConfig, parsed.object.open)) {
      const property = parseProperty(text);
      if (property.key === 'vitePlugin') {
        fail(
          'sets vitePlugin, which SvelteKit 3 removed: its options go into sveltekit({...}) directly'
        );
      }
      if (property.key !== 'kit') {
        moved.push(property);
        continue;
      }
      // `kit: { ... } && { ... }` would move only its first object.
      if (
        !property.value.startsWith('{') ||
        withoutComments(
          property.value.slice(skipBalanced(property.value, 0, '{', '}'))
        ).trim()
      ) {
        fail('has a kit option that is not an object literal');
      }
      for (const kitText of objectProperties(property.value, 0)) {
        moved.push(parseProperty(kitText));
      }
    }
  } catch (cause) {
    if (!(cause instanceof ConfigError)) throw cause;
    return { status: 'refused', reason: `svelte.config.js ${cause.message}` };
  }
  if (moved.length === 0) {
    return { status: 'refused', reason: 'svelte.config.js moves no options' };
  }
  if (moved.some((property) => hasMultilineString(property.value))) {
    return {
      status: 'refused',
      reason:
        'svelte.config.js has a string over several lines, which moving would re-indent'
    };
  }

  const viteCode = codeOnly(viteConfig);
  const calls = [...viteCode.matchAll(/\bsveltekit\s*\(/gu)].map(
    (match) => match.index
  );
  if (calls.length === 0) {
    return {
      status: 'refused',
      reason: 'vite.config.ts has no sveltekit() call to move the options into'
    };
  }
  if (calls.length > 1) {
    return {
      status: 'refused',
      reason: 'vite.config.ts has more than one sveltekit() call'
    };
  }
  const call = calls[0];
  const open =
    call +
    'sveltekit'.length +
    viteConfig.slice(call + 'sveltekit'.length).indexOf('(');
  const close = skipBalanced(viteConfig, open, '(', ')') - 1;
  const argument = viteConfig.slice(open + 1, close);
  const existing = [];
  if (argument.trim()) {
    const objectOpen = open + 1 + argument.indexOf('{');
    // `sveltekit({ ... }.options)` would merge into the wrong object.
    if (
      !argument.trim().startsWith('{') ||
      withoutComments(
        viteConfig.slice(skipBalanced(viteConfig, objectOpen, '{', '}'), close)
      )
        .trim()
        .replace(/^,$/u, '')
    ) {
      return {
        status: 'refused',
        reason:
          'the sveltekit() call takes something other than an object literal'
      };
    }
    try {
      for (const text of objectProperties(viteConfig, objectOpen)) {
        existing.push(parseProperty(text));
      }
    } catch (cause) {
      if (!(cause instanceof ConfigError)) throw cause;
      return {
        status: 'refused',
        reason: `the sveltekit() options ${cause.message}`
      };
    }
  }
  if (hasMultilineString(argument)) {
    return {
      status: 'refused',
      reason:
        'the sveltekit() options hold a string over several lines, which moving would re-indent'
    };
  }
  const duplicate = moved.find((property) =>
    existing.some((option) => option.key === property.key)
  );
  if (duplicate) {
    return {
      status: 'refused',
      reason: `vite.config.ts already sets the sveltekit option "${duplicate.key}"`
    };
  }

  const imports = leadingImports(viteConfig);
  const existingBindings = new Set(
    imports.flatMap((item) => importBindings(item.text))
  );
  // Only the imports the moved options use travel with them: a type imported
  // for a `satisfies` annotation stays behind with that annotation.
  const movedCode = codeOnly(
    moved.map((property) => property.value).join('\n')
  );
  const isUsed = (name) =>
    new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'u').test(
      movedCode
    );
  const addedImports = [];
  for (const declaration of parsed.imports) {
    const bindings = importBindings(declaration);
    const used = bindings.filter(isUsed);
    if (bindings.length > 0 && used.length === 0) continue;
    if (used.length !== bindings.length) {
      return {
        status: 'refused',
        reason: `the import "${declaration}" mixes names the moved options use and names they do not`
      };
    }
    const collision = bindings.find(
      (name) =>
        existingBindings.has(name) ||
        new RegExp(
          `(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`,
          'u'
        ).test(viteCode)
    );
    if (collision) {
      return {
        status: 'refused',
        reason: `vite.config.ts already uses "${collision}", which svelte.config.js imports`
      };
    }
    bindings.forEach((name) => existingBindings.add(name));
    addedImports.push(declaration);
  }

  const lineStart = viteConfig.lastIndexOf('\n', call) + 1;
  const lineIndent = viteConfig.slice(lineStart, call).match(/^\s*/u)[0];
  const propertyIndent = `${lineIndent}  `;
  const existingText = argument.trim()
    ? indentBlock(
        argument
          .slice(argument.indexOf('{') + 1, argument.lastIndexOf('}'))
          .trim(),
        propertyIndent
      )
    : '';
  const movedLines = moved.map(
    (property) =>
      `${propertyIndent}${property.key}: ${indentValue(
        property.value,
        propertyIndent
      )}`
  );
  const pieces = [existingText, ...movedLines].filter(Boolean);
  const body = pieces
    .map((piece, index) =>
      index < pieces.length - 1 ? withComma(piece) : piece
    )
    .join('\n');
  let payload = `${viteConfig.slice(0, call)}sveltekit({\n${body}\n${lineIndent}})${viteConfig.slice(close + 1)}`;
  if (addedImports.length) {
    const last = leadingImports(payload).at(-1);
    const end = last ? last.end : 0;
    payload = `${payload.slice(0, end)}\n${addedImports.join('\n')}${payload.slice(end)}`;
  }
  return {
    status: 'move',
    viteConfig: payload,
    options: moved.map((property) => property.key)
  };
}
