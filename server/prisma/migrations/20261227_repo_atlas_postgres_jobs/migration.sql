-- Add durable, resumable processing metadata without changing existing job or snapshot IDs.
-- Existing jobs stay on the legacy Redis path until they are drained or explicitly migrated.
ALTER TABLE "repo_atlas_jobs"
  ADD COLUMN "idempotency_key" VARCHAR(128),
  ADD COLUMN "processing_mode" VARCHAR(20) NOT NULL DEFAULT 'LEGACY_REDIS',
  ADD COLUMN "branch_name" VARCHAR(200),
  ADD COLUMN "gemini_consent" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "lease_owner" VARCHAR(128),
  ADD COLUMN "lease_token" UUID,
  ADD COLUMN "lease_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "attempt_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "retry_limit" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "next_retry_at" TIMESTAMPTZ(6),
  ADD COLUMN "checkpoint" JSONB;

ALTER TABLE "repo_atlas_jobs"
  ADD CONSTRAINT "ck_repo_atlas_job_attempts" CHECK ("attempt_count" >= 0 AND "retry_limit" BETWEEN 1 AND 5);

CREATE UNIQUE INDEX "uq_repo_atlas_idempotency_key"
  ON "repo_atlas_jobs"("idempotency_key");

CREATE INDEX "idx_repo_atlas_job_claim"
  ON "repo_atlas_jobs"("processing_mode", "status", "next_retry_at", "lease_expires_at");
