const semanticVersionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const siteModuleEnginePattern = /\bengineVersion\s*:\s*(['"])([^'"\r\n]+)\1/g;

function parseSemanticVersion(value, label) {
  const match = String(value).match(semanticVersionPattern);
  if (!match) {
    throw new Error(`${label} must use a semantic version such as 1.2.3.`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left, right) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export function satisfiesSiteModuleEngineVersion(actualValue, constraint) {
  if (constraint === '*') return true;
  const actual = parseSemanticVersion(
    actualValue,
    `CMS engine version "${actualValue}"`
  );
  if (!constraint.startsWith('^')) {
    const expected = parseSemanticVersion(
      constraint,
      `Site module engine constraint "${constraint}"`
    );
    return compareVersions(actual, expected) === 0;
  }

  const minimum = parseSemanticVersion(
    constraint.slice(1),
    `Site module engine constraint "${constraint}"`
  );
  if (compareVersions(actual, minimum) < 0) return false;
  if (minimum[0] > 0) return actual[0] === minimum[0];
  if (minimum[1] > 0) {
    return actual[0] === 0 && actual[1] === minimum[1];
  }
  return actual[0] === 0 && actual[1] === 0 && actual[2] === minimum[2];
}

export function inspectSiteModuleEngineSource(source) {
  const matches = [...String(source).matchAll(siteModuleEnginePattern)];
  if (matches.length === 0) {
    throw new Error('No static engineVersion string was found.');
  }
  if (matches.length > 1) {
    throw new Error('More than one engineVersion declaration was found.');
  }

  const [match] = matches;
  const engineVersion = match[2];
  const relativeStart = match[0].lastIndexOf(engineVersion);
  const valueStart = (match.index ?? 0) + relativeStart;
  return {
    engineVersion,
    valueStart,
    valueEnd: valueStart + engineVersion.length
  };
}

export function planSiteModuleEngineUpdate(source, targetVersion) {
  parseSemanticVersion(targetVersion, 'Target CMS engine version');
  const inspected = inspectSiteModuleEngineSource(source);
  const nextEngineVersion = satisfiesSiteModuleEngineVersion(
    targetVersion,
    inspected.engineVersion
  )
    ? inspected.engineVersion
    : `^${targetVersion}`;
  return {
    from: inspected.engineVersion,
    to: nextEngineVersion,
    changed: inspected.engineVersion !== nextEngineVersion,
    payload:
      inspected.engineVersion === nextEngineVersion
        ? source
        : source.slice(0, inspected.valueStart) +
          nextEngineVersion +
          source.slice(inspected.valueEnd)
  };
}
