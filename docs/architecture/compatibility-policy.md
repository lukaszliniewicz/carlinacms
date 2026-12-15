# CarlinaCMS compatibility policy

CarlinaCMS uses semantic versions for published packages and a synchronized
release train for the engine and first-party modules during the `0.x`
incubation period.

## Version rules

- Every package in one release train has the same version.
- Installation manifests pin exact `@carlinacms/*` versions. Version ranges
  are not used for production installations.
- Internal package dependencies are exact. Workspace development uses the
  equivalent `workspace:<version>` form.
- Module metadata declares the compatible engine range. During the fixed
  train, first-party modules require the matching engine minor line.
- A patch release is backward compatible within its minor line and does not
  require site source changes.
- During `0.x`, a minor release may contain breaking changes. Its release
  notes and upgrade guide must identify every required site and data change.
- A package with a schema change must include an immutable migration manifest.
  Installing the package never executes that migration.

## Supported combinations

Before the first stable release, the supported production combination is a
complete, matching release train. The current train and the immediately
previous patch of the same minor line receive defect fixes when practical.

CI validates:

- all packages at the proposed train version;
- a core-only generic consumer;
- a generic all-module consumer;
- an affected real installation through its own update pull request;
- fresh schema creation and the documented supported upgrade path whenever a
  migration changes.

Independent module versions may be introduced only when the module has:

1. an explicit engine compatibility range;
2. a namespaced and checksummed migration bundle;
3. tests against every promised engine combination;
4. an owner able to publish and support it independently.

## Release-note contract

Every Changeset must state:

- the observable change;
- whether application code must change;
- whether configuration or environment variables change;
- whether database migrations exist;
- whether REST, OpenAPI, MCP, URLs, or stored content change.

Release notes use an explicit `Migration` section. Write `None` when no
migration is required; silence is not considered a migration declaration.

## Deprecation and removal

Deprecations identify their replacement and earliest removal version.
Compatibility adapters remain for at least one normal release cycle unless a
security issue makes that unsafe. Stored data and public routes follow the
longer expand-migrate-contract policy in the persistence documentation.
