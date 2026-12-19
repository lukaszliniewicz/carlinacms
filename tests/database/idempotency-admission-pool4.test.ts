import { describeAdmissionLoad } from './support/admission-load';

// Eight publishes at once against a pool of four: twice as many envelopes as
// connections, each asking for a second connection for its publication. Then
// twelve more, started every 150 ms, which is the reviewer's sustained load.
describeAdmissionLoad({
  poolSize: 4,
  simultaneous: 8,
  staggered: 12,
  spacingMs: 150,
  stallSeconds: 0.3,
  settleWithinMs: 60_000
});
