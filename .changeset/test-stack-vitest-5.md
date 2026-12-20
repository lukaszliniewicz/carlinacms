---
'@carlinacms/cli': patch
---

Generate starter sites with Vitest 5.1 and follow its migration contracts.
Property tests import `* as fc` and await `fc.assert`.

Vitest 5 clears every mock's recorded calls before each test (`clearMocks`
now defaults to true). The platform's suites keep their assertions in the
tests that record the calls, so no test needed a configuration opt-out.

Site work: move site tests to Vitest 5.1. In property tests use `import * as
fc` and `await fc.assert`; a test that inspects mock calls recorded in
`beforeAll` or at module scope must record them where it asserts. jsdom 31.3
and fast-check 5 arrive with the packages and the site's own test stack.

Migration: None.
