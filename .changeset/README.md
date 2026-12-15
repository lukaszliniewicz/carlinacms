# CarlinaCMS Changesets

Every publishable platform or module change needs a Changeset:

```sh
pnpm changeset
```

CarlinaCMS currently uses one fixed release train. A Changeset for one
published package advances all packages to the same version. The description
must cover observable behavior and contain an explicit migration declaration:

```text
Migration: None.
```

When migration or site work is required, name the migration identities and
the required installation changes instead. The version workflow updates
package manifests, internal exact versions, module engine ranges, consumer
workspace pins, and the engine version constant together.

The generic reference application is a consumer, not a published package,
and therefore does not receive Changesets.
