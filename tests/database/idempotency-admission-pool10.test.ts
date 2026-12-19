import { describeAdmissionLoad } from './support/admission-load';

// Ten publishes at once against a pool of ten: every connection held by an
// envelope, each asking for a second one for its publication. Then twenty
// more, started every 150 ms, each stalling its publication for 600 ms.
describeAdmissionLoad({
  poolSize: 10,
  simultaneous: 10,
  staggered: 20,
  spacingMs: 150,
  stallSeconds: 0.6,
  settleWithinMs: 60_000
});
