import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const publishableManifests = [
  'packages/cms-agent/package.json',
  'packages/cms-cli/package.json',
  'packages/cms-core/package.json',
  'packages/cms-media/package.json',
  'packages/cms-sveltekit/package.json',
  'packages/domain-contracts/package.json',
  'packages/integration-altcha/package.json',
  'packages/integration-google-calendar/package.json',
  'packages/integration-icalendar/package.json',
  'packages/integration-stripe-checkout/package.json',
  'packages/integration-turnstile/package.json',
  'packages/modules/calendar/package.json',
  'packages/modules/contact/package.json',
  'packages/modules/consent/package.json',
  'packages/modules/crm/package.json',
  'packages/modules/booking/package.json',
  'packages/modules/payments/package.json',
  'packages/modules/documentation/package.json',
  'packages/modules/news/package.json',
  'packages/modules/people/package.json'
];

function runGit(args) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });

  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new Error(
      `git ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`
    );
  }

  return result.stdout.trim();
}

function readExpectedRef() {
  const optionIndex = process.argv.indexOf('--expected-commit');
  if (optionIndex === -1) {
    return 'HEAD';
  }

  const value = process.argv[optionIndex + 1];
  if (!value || value.startsWith('--')) {
    throw new Error('--expected-commit requires a Git revision');
  }

  return value;
}

const expectedCommit = runGit(['rev-parse', `${readExpectedRef()}^{commit}`]);
const failures = [];

for (const manifestPath of publishableManifests) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const tag = `${manifest.name}@${manifest.version}`;

  try {
    const tagType = runGit(['cat-file', '-t', tag]);
    const localCommit = runGit(['rev-list', '-n', '1', tag]);
    const remoteTag = runGit([
      'ls-remote',
      '--tags',
      'origin',
      `refs/tags/${tag}^{}`
    ]);
    const remoteCommit = remoteTag.split(/\s+/u)[0] ?? '';

    if (tagType !== 'tag') {
      failures.push(`${tag}: expected an annotated tag, found ${tagType}`);
    }
    if (localCommit !== expectedCommit) {
      failures.push(
        `${tag}: local target ${localCommit || '<missing>'} is not ${expectedCommit}`
      );
    }
    if (remoteCommit !== expectedCommit) {
      failures.push(
        `${tag}: remote target ${remoteCommit || '<missing>'} is not ${expectedCommit}`
      );
    }
  } catch (error) {
    failures.push(
      `${tag}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

if (failures.length > 0) {
  console.error('CarlinaCMS release-tag verification failed:');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(
  `Verified ${publishableManifests.length} annotated CarlinaCMS release tags at ${expectedCommit}.`
);
