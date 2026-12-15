DROP TEMPORARY TABLE IF EXISTS public_protocol_0005_rollback_guard;
CREATE TEMPORARY TABLE public_protocol_0005_rollback_guard (
  violation tinyint NOT NULL,
  CONSTRAINT public_protocol_0005_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO public_protocol_0005_rollback_guard (violation)
  SELECT 1 FROM public_protocol_rate_limits LIMIT 1;
INSERT INTO public_protocol_0005_rollback_guard (violation)
  SELECT 1 FROM public_protocol_idempotency_claims LIMIT 1;
INSERT INTO public_protocol_0005_rollback_guard (violation)
  SELECT 1 FROM public_protocol_audit_events LIMIT 1;
DROP TEMPORARY TABLE public_protocol_0005_rollback_guard;

DROP TABLE public_protocol_audit_events;
DROP TABLE public_protocol_idempotency_claims;
DROP TABLE public_protocol_rate_limits;
