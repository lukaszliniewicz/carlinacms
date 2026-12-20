// Changesets 3 reads commit, pull request and author metadata through the
// GitHub API while versioning, and its GitHub changelog adapter requires a
// token even for a public repository. Fail before `changeset version` edits
// files, rather than part-way through a release.
const token = process.env.GITHUB_TOKEN?.trim();

if (!token) {
  console.error(
    'GITHUB_TOKEN is required to version a release: the GitHub changelog ' +
      'adapter reads commit and pull request metadata with it. Expose one ' +
      'with `export GITHUB_TOKEN="$(gh auth token)"` and run the command again.'
  );
  process.exit(1);
}
