CREATE TABLE public_protocol_rate_limits (
  id varchar(36) NOT NULL,
  protocol_id varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  partition_hash varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  window_started_at datetime(6) NOT NULL,
  window_expires_at datetime(6) NOT NULL,
  request_count int NOT NULL DEFAULT 0,
  lock_version int NOT NULL DEFAULT 1,
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY public_protocol_rate_limit_key_unique (protocol_id, partition_hash),
  KEY public_protocol_rate_limit_expiry_idx (window_expires_at),
  CONSTRAINT public_protocol_rate_limit_protocol_ck CHECK (protocol_id REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT public_protocol_rate_limit_partition_ck CHECK (partition_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT public_protocol_rate_limit_window_ck CHECK (window_expires_at > window_started_at),
  CONSTRAINT public_protocol_rate_limit_count_ck CHECK (request_count >= 0),
  CONSTRAINT public_protocol_rate_limit_lock_ck CHECK (lock_version >= 1)
) ENGINE=InnoDB;

CREATE TABLE public_protocol_idempotency_claims (
  id varchar(36) NOT NULL,
  protocol_id varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  partition_hash varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  key_hash varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_hash varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  correlation_id varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'claimed',
  claim_token_hash varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  response_status int NULL,
  response json NULL,
  claimed_at datetime(6) NOT NULL,
  completed_at datetime(6) NULL,
  expires_at datetime(6) NOT NULL,
  lock_version int NOT NULL DEFAULT 1,
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY public_protocol_idempotency_key_unique (protocol_id, partition_hash, key_hash),
  KEY public_protocol_idempotency_expiry_idx (expires_at),
  UNIQUE KEY public_protocol_idempotency_claim_token_unique (claim_token_hash),
  CONSTRAINT public_protocol_idempotency_protocol_ck CHECK (protocol_id REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT public_protocol_idempotency_correlation_ck CHECK (correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT public_protocol_idempotency_partition_ck CHECK (partition_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT public_protocol_idempotency_key_ck CHECK (key_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT public_protocol_idempotency_payload_ck CHECK (payload_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT public_protocol_idempotency_claim_ck CHECK (claim_token_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT public_protocol_idempotency_status_ck CHECK (status IN ('claimed', 'completed')),
  CONSTRAINT public_protocol_idempotency_lifecycle_ck CHECK (
    (status = 'claimed' AND response_status IS NULL AND response IS NULL AND completed_at IS NULL)
    OR (status = 'completed' AND response_status BETWEEN 200 AND 499 AND response IS NOT NULL AND completed_at IS NOT NULL)
  ),
  CONSTRAINT public_protocol_idempotency_expiry_ck CHECK (expires_at > claimed_at),
  CONSTRAINT public_protocol_idempotency_lock_ck CHECK (lock_version >= 1)
) ENGINE=InnoDB;

CREATE TABLE public_protocol_audit_events (
  id varchar(36) NOT NULL,
  protocol_id varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  correlation_id varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  outcome varchar(32) NOT NULL,
  facts json NOT NULL,
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY public_protocol_audit_protocol_idx (protocol_id, created_at, id),
  KEY public_protocol_audit_retention_idx (created_at, id),
  CONSTRAINT public_protocol_audit_protocol_ck CHECK (protocol_id REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT public_protocol_audit_correlation_ck CHECK (correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT public_protocol_audit_outcome_ck CHECK (outcome IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed'))
) ENGINE=InnoDB;
