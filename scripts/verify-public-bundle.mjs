import {
  formatAnonymousPublicBundleLine,
  verifyAnonymousPublicBundle
} from './lib/public-bundle-gate.mjs';

/**
 * @param {string[]} arguments_
 * @returns {{ directory: string, publicViews: string[], staticPage: boolean }}
 */
function parseArguments(arguments_) {
  let directory;
  let staticPage = false;
  const publicViews = [];
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === '--static-page') {
      staticPage = true;
    } else if (argument === '--public-view') {
      const publicView = arguments_[index + 1];
      if (!publicView) {
        throw new Error('Option --public-view requires a source path.');
      }
      index += 1;
      publicViews.push(publicView);
    } else if (!argument.startsWith('--') && !directory) {
      directory = argument;
    } else {
      throw new Error(
        'Usage: node scripts/verify-public-bundle.mjs <siteDirectory> [--static-page | --public-view <src>...]'
      );
    }
  }
  if (!directory) {
    throw new Error(
      'Usage: node scripts/verify-public-bundle.mjs <siteDirectory> [--static-page | --public-view <src>...]'
    );
  }
  if (staticPage && publicViews.length > 0) {
    throw new Error('Use either --static-page or --public-view, not both.');
  }
  return { directory, publicViews: staticPage ? [] : publicViews, staticPage };
}

try {
  const { directory, publicViews, staticPage } = parseArguments(
    process.argv.slice(2)
  );
  const bundle = await verifyAnonymousPublicBundle(
    directory,
    staticPage || publicViews.length > 0 ? { publicViews } : {}
  );
  console.log(formatAnonymousPublicBundleLine(bundle));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
