# `@carlinacms/domain-contracts`

Framework-independent capability contracts for the CarlinaCMS CRM, Booking, Payments and Calendar domains: the party directory, legal receipts, outbound communication, address assistance, payment collection, cancellation and settlement, provider adapters and calendar channels. The modules and integrations that provide or consume these capabilities depend on this package; a site needs it directly only when its own code imports a contract. A site without those modules never installs it.

The generic capability mechanism and the data-subject retention contract stay in `@carlinacms/core`.

Install the exact release-train version your site uses:

```sh
pnpm add --save-exact @carlinacms/domain-contracts
```

Documentation: [CarlinaCMS documentation](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/workspace-packages.md)
