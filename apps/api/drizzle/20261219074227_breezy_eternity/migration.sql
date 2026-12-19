CREATE TABLE `analyses` (
	`id` text PRIMARY KEY,
	`incident_id` text NOT NULL,
	`mode` text NOT NULL,
	`outcome` text NOT NULL,
	`baseline_revision` integer NOT NULL,
	`evidence_ids` text NOT NULL,
	`provenance` text NOT NULL,
	`result` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	CONSTRAINT `fk_analyses_incident_id_incidents_id_fk` FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON DELETE CASCADE,
	CONSTRAINT "analyses_bounds" CHECK("mode" IN ('fixture','live') AND "outcome" IN ('queued','running','valid','unavailable','interrupted') AND "baseline_revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE `analysis_cache` (
	`cache_key` text PRIMARY KEY,
	`mode` text NOT NULL,
	`route_id` text NOT NULL,
	`model` text NOT NULL,
	`schema_version` integer NOT NULL,
	`config_version` integer NOT NULL,
	`response` text NOT NULL,
	`expires_at` integer NOT NULL,
	`byte_count` integer NOT NULL,
	CONSTRAINT `fk_analysis_cache_route_id_provider_health_route_id_fk` FOREIGN KEY (`route_id`) REFERENCES `provider_health`(`route_id`),
	CONSTRAINT "cache_bounds" CHECK("mode" IN ('fixture','live') AND "byte_count" BETWEEN 0 AND 16384 AND json_valid("response") AND length(CAST("response" AS BLOB)) = "byte_count")
);
--> statement-breakpoint
CREATE TABLE `audit_events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`incident_id` text,
	`type` text NOT NULL,
	`actor` text NOT NULL,
	`source` text NOT NULL,
	`payload` text NOT NULL,
	`occurred_at` integer NOT NULL,
	CONSTRAINT `fk_audit_events_incident_id_incidents_id_fk` FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `decisions` (
	`id` text PRIMARY KEY,
	`validation_id` text NOT NULL UNIQUE,
	`actor` text NOT NULL,
	`decision` text NOT NULL,
	`incident_version` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_decisions_validation_id_validations_id_fk` FOREIGN KEY (`validation_id`) REFERENCES `validations`(`id`) ON DELETE CASCADE,
	CONSTRAINT "decision_bounds" CHECK("actor" = 'local_operator' AND "decision" IN ('approve','reject') AND "incident_version" >= 0)
);
--> statement-breakpoint
CREATE TABLE `demo_service` (
	`id` text PRIMARY KEY,
	`target_key` text NOT NULL UNIQUE,
	`fixture_epoch` integer NOT NULL,
	`config_revision` integer NOT NULL,
	`scenario` text NOT NULL,
	`request_timeout_ms` integer NOT NULL,
	`readiness_mode` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "demo_target" CHECK("target_key" = 'demo'),
	CONSTRAINT "demo_revision" CHECK("config_revision" >= 0 AND "fixture_epoch" >= 0),
	CONSTRAINT "demo_config" CHECK("request_timeout_ms" BETWEEN 25 AND 1250 AND "readiness_mode" IN ('accepting','misconfigured') AND "scenario" IN ('healthy','SCN-01','SCN-02','SCN-03'))
);
--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY,
	`service_id` text NOT NULL,
	`incident_id` text,
	`kind` text NOT NULL,
	`epoch` integer NOT NULL,
	`revision` integer NOT NULL,
	`observed_at` integer NOT NULL,
	`correlation_id` text NOT NULL,
	`payload` text NOT NULL,
	`byte_count` integer NOT NULL,
	CONSTRAINT `fk_evidence_service_id_demo_service_id_fk` FOREIGN KEY (`service_id`) REFERENCES `demo_service`(`id`),
	CONSTRAINT `fk_evidence_incident_id_incidents_id_fk` FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON DELETE CASCADE,
	CONSTRAINT "evidence_bounds" CHECK("kind" IN ('probe','log') AND "epoch" >= 0 AND "revision" >= 0 AND "byte_count" BETWEEN 0 AND 16384 AND json_valid("payload") AND length(CAST("payload" AS BLOB)) = "byte_count")
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`actor` text NOT NULL,
	`key` text NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`fingerprint` text NOT NULL,
	`result_status` integer NOT NULL,
	`operation_id` text,
	`receipt` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `idempotency_keys_pk` PRIMARY KEY(`actor`, `key`)
);
--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` text PRIMARY KEY,
	`service_id` text NOT NULL,
	`epoch` integer NOT NULL,
	`state` text NOT NULL,
	`state_version` integer NOT NULL,
	`opened_at` integer NOT NULL,
	`closed_at` integer,
	`active_analysis_id` text,
	`active_proposal_id` text,
	`active_validation_id` text,
	`active_recovery_id` text,
	CONSTRAINT `fk_incidents_service_id_demo_service_id_fk` FOREIGN KEY (`service_id`) REFERENCES `demo_service`(`id`),
	CONSTRAINT "incident_state" CHECK("state" IN ('DETECTED', 'DIAGNOSING', 'AI_UNAVAILABLE', 'PROPOSED', 'VALIDATING', 'VALIDATION_FAILED', 'AWAITING_APPROVAL', 'REJECTED', 'APPROVED', 'APPLYING', 'VERIFYING_LIVE', 'RECOVERED', 'ROLLING_BACK', 'VERIFYING_ROLLBACK', 'ROLLBACK_COMPLETE', 'RECONCILIATION_REQUIRED', 'CLOSED_BY_RESET') AND "epoch" >= 0 AND "state_version" >= 0),
	CONSTRAINT "incident_closed" CHECK(("closed_at" IS NOT NULL) = ("state" IN ('RECOVERED','CLOSED_BY_RESET')))
);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` text PRIMARY KEY,
	`analysis_id` text NOT NULL UNIQUE,
	`candidate_digest` text NOT NULL,
	`epoch` integer NOT NULL,
	`base_revision` integer NOT NULL,
	`field` text NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`baseline_config` text NOT NULL,
	`candidate_config` text NOT NULL,
	CONSTRAINT `fk_proposals_analysis_id_analyses_id_fk` FOREIGN KEY (`analysis_id`) REFERENCES `analyses`(`id`) ON DELETE CASCADE,
	CONSTRAINT "proposal_change" CHECK("epoch" >= 0 AND "base_revision" >= 0 AND "before" <> "after" AND (
  ("field" = 'requestTimeoutMs' AND json_type("before") = 'integer' AND json_type("after") = 'integer'
   AND json_extract("before", '$') BETWEEN 25 AND 1250 AND json_extract("after", '$') BETWEEN 25 AND 1250)
  OR ("field" = 'readinessMode' AND json_extract("before", '$') IN ('accepting','misconfigured')
      AND json_extract("after", '$') IN ('accepting','misconfigured'))))
);
--> statement-breakpoint
CREATE TABLE `provider_health` (
	`route_id` text PRIMARY KEY,
	`mode` text NOT NULL,
	`circuit` text NOT NULL,
	`consecutive_failures` integer NOT NULL,
	`open_until` integer,
	`rate_limited_until` integer,
	`recovery_probe_lease` text,
	`recovery_probe_expires_at` integer,
	CONSTRAINT "provider_health_bounds" CHECK("mode" IN ('fixture','live') AND "circuit" IN ('closed','open','half_open') AND "consecutive_failures" >= 0)
);
--> statement-breakpoint
CREATE TABLE `provider_usage` (
	`id` text PRIMARY KEY,
	`route_id` text NOT NULL,
	`analysis_id` text,
	`quota_scope` text NOT NULL,
	`reserved_requests` integer NOT NULL,
	`reserved_input_tokens` integer NOT NULL,
	`reserved_output_tokens` integer NOT NULL,
	`reported_input_tokens` integer,
	`reported_output_tokens` integer,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`outcome` text NOT NULL,
	CONSTRAINT `fk_provider_usage_route_id_provider_health_route_id_fk` FOREIGN KEY (`route_id`) REFERENCES `provider_health`(`route_id`),
	CONSTRAINT `fk_provider_usage_analysis_id_analyses_id_fk` FOREIGN KEY (`analysis_id`) REFERENCES `analyses`(`id`) ON DELETE SET NULL,
	CONSTRAINT "usage_counts" CHECK("reserved_requests" > 0 AND "reserved_input_tokens" >= 0 AND "reserved_output_tokens" >= 0)
);
--> statement-breakpoint
CREATE TABLE `recovery_attempts` (
	`id` text PRIMARY KEY,
	`decision_id` text NOT NULL UNIQUE,
	`proposal_id` text NOT NULL UNIQUE,
	`step` text NOT NULL,
	`prior_config` text,
	`prior_revision` integer,
	`applied_revision` integer,
	`applied_at` integer,
	`verification_deadline` integer,
	`result` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_recovery_attempts_decision_id_decisions_id_fk` FOREIGN KEY (`decision_id`) REFERENCES `decisions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_recovery_attempts_proposal_id_proposals_id_fk` FOREIGN KEY (`proposal_id`) REFERENCES `proposals`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `rollbacks` (
	`recovery_id` text PRIMARY KEY,
	`expected_candidate_revision` integer,
	`restored_revision` integer,
	`config_outcome` text NOT NULL,
	`health_outcome` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`reason` text,
	CONSTRAINT `fk_rollbacks_recovery_id_recovery_attempts_id_fk` FOREIGN KEY (`recovery_id`) REFERENCES `recovery_attempts`(`id`) ON DELETE CASCADE,
	CONSTRAINT "rollback_outcomes" CHECK("config_outcome" IN ('restored','prior_already_current','write_failed','unknown') AND "health_outcome" IN ('healthy','unhealthy','unverified'))
);
--> statement-breakpoint
CREATE TABLE `validations` (
	`id` text PRIMARY KEY,
	`proposal_id` text NOT NULL,
	`epoch` integer NOT NULL,
	`revision` integer NOT NULL,
	`candidate_digest` text NOT NULL,
	`manifest_digest` text NOT NULL,
	`image_digest` text NOT NULL,
	`check_version` text NOT NULL,
	`check_outcomes` text,
	`status` text NOT NULL,
	`cleanup_status` text NOT NULL,
	`container_id` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	CONSTRAINT `fk_validations_proposal_id_proposals_id_fk` FOREIGN KEY (`proposal_id`) REFERENCES `proposals`(`id`) ON DELETE CASCADE,
	CONSTRAINT "validation_status" CHECK("status" IN ('queued','running','passed','failed','interrupted') AND "cleanup_status" IN ('pending','clean','unresolved') AND ("status" <> 'passed' OR "cleanup_status" = 'clean'))
);
--> statement-breakpoint
CREATE INDEX `analyses_incident` ON `analyses` (`incident_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `cache_expiry` ON `analysis_cache` (`expires_at`);--> statement-breakpoint
CREATE INDEX `audit_incident_page` ON `audit_events` (`incident_id`,`seq`);--> statement-breakpoint
CREATE INDEX `evidence_incident_page` ON `evidence` (`incident_id`,`observed_at`,`id`);--> statement-breakpoint
CREATE INDEX `evidence_service_window` ON `evidence` (`service_id`,`epoch`,`observed_at`);--> statement-breakpoint
CREATE INDEX `evidence_correlation` ON `evidence` (`service_id`,`epoch`,`correlation_id`);--> statement-breakpoint
CREATE INDEX `receipts_created` ON `idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `incidents_active_service` ON `incidents` (`service_id`) WHERE "incidents"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX `incidents_page` ON `incidents` (`opened_at`,`id`);--> statement-breakpoint
CREATE INDEX `usage_scope_time` ON `provider_usage` (`quota_scope`,`started_at`);--> statement-breakpoint
CREATE INDEX `usage_route_time` ON `provider_usage` (`route_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `validation_proposal` ON `validations` (`proposal_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `validation_active_slot` ON `validations` ((1)) WHERE "validations"."status" IN ('queued','running') OR "validations"."cleanup_status" <> 'clean';