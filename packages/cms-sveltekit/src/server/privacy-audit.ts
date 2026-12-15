/**
 * Narrow server-only privacy audit boundary.
 *
 * Privacy participants and headless workers must not import the complete
 * operations barrel: that surface also composes route adapters and other
 * SvelteKit runtime dependencies. Keep provenance issuing and projection
 * available without pulling those unrelated modules into a private worker.
 */
export {
  dataSubjectRetentionAuditContextFromOperation,
  dataSubjectRetentionAuditContextFromWorker,
  dataSubjectRetentionAuditReferenceForParticipant,
  isTrustedDataSubjectRetentionAuditContextV2,
  type OperationContext
} from './operations/context';
