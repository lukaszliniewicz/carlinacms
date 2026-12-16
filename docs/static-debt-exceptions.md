# Reviewed static-rule exceptions

Owner: CarlinaCMS maintainer
Created: 2026-10-12
Review by: 2026-12-22, the original debt deadline

The [exact inventory](static-debt-exceptions.json) records paths, expressions,
contracts and removal conditions. Local directives keep every other expression
and component analyzed. No analyzer exclusion or baseline allowance is broadened.

- **Control bytes:** 86 exact expressions are inventoried. The original review
  covered 83, including four pre-existing exceptions and the 79 findings
  reviewed in this cleanup; three moved into package source when Booking's
  abuse-protection helper became module and engine code. C0/DEL, C1, NUL, cookie
  octets and whitespace-permitting subsets have different grammars. Preserve the
  source and flags; one Unicode property is not a behavior-preserving
  replacement. [ESLint permits this exception](https://eslint.org/docs/latest/rules/no-control-regex).
- **HTML:** fourteen sinks render canonical sanitized rich text, strict Mermaid
  SVG, bounded theme CSS or escaped bootstrap/JSON-LD scripts. Rendering
  components require that caller contract. Translation block snapshots are
  sanitized on input, reconciliation, cloning and database readback; field
  snapshots remain plain text.
- **Navigation:** fourteen anchors accept external/fragment destinations as well
  as internal paths. Internal destinations use the installed SvelteKit 2
  `resolve` API with base-free paths; external and fragment destinations retain
  their values. Narrow directives cover branches the rule cannot prove.
- **Bindable props:** five ordinary mixed `$props()` declarations contain
  writable bindings and read-only props. Keep the binding behavior; do not add
  wrappers or state solely to silence `prefer-const`.
- **Public interfaces and aliases:** eight interfaces keep declaration merging;
  nineteen supported aliases keep function/value identity with Knip's
  [`@alias` tag](https://knip.dev/reference/jsdoc-tsdoc-tags). These are existing
  compatibility APIs, not unused private implementations.
- **Error causes:** two migration recovery branches attach both failures through
  an aggregate cause while preserving the outer error class and message.
- **Compiler and native runtime:** the reference consumer's Sharp and the
  creation template's four declarations (OAuth, two ProseMirror packages and
  Sharp) are ignored by name in each workspace's Knip configuration, not
  carried as baseline entries, since they are requirements rather than debt
  (moved 2026-12-16). OAuth and ProseMirror declarations support consumer
  compilation; Sharp must resolve its platform binary from the installed
  package context. Removing the latter caused the packed production OpenAPI
  endpoint to return 500.

Remove an exception when the owning contract or analyzer no longer requires it.
Review the inventory by the date above; removing historical findings never resets
that deadline. The inventory also records 15 creation-template directives.
Installations retain local inventories and compiler/runtime requirements.
