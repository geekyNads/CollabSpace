CREATE TABLE "repo_atlas_snapshots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "repository_id" UUID,
  "workspace_id" UUID,
  "owner_login" VARCHAR(255) NOT NULL,
  "repository_name" VARCHAR(255) NOT NULL,
  "commit_sha" VARCHAR(64) NOT NULL,
  "graph" JSONB NOT NULL,
  "analysis_mode" VARCHAR(24) NOT NULL DEFAULT 'STATIC',
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "repo_atlas_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "repo_atlas_snapshots_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "repo_atlas_snapshots_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_repo_atlas_snapshot_repository_commit" ON "repo_atlas_snapshots"("repository_id", "commit_sha");
CREATE INDEX "idx_repo_atlas_public_snapshot" ON "repo_atlas_snapshots"("owner_login", "repository_name", "commit_sha");
CREATE INDEX "idx_repo_atlas_snapshot_workspace" ON "repo_atlas_snapshots"("workspace_id", "created_at" DESC);

CREATE TABLE "repo_atlas_jobs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "active_key" VARCHAR(512),
  "rerun_requested" BOOLEAN NOT NULL DEFAULT FALSE,
  "repository_id" UUID,
  "workspace_id" UUID,
  "requested_by" UUID,
  "owner_login" VARCHAR(255) NOT NULL,
  "repository_name" VARCHAR(255) NOT NULL,
  "commit_sha" VARCHAR(64),
  "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
  "stage" VARCHAR(40) NOT NULL DEFAULT 'QUEUED',
  "error_message" VARCHAR(500),
  "snapshot_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMPTZ(6),
  CONSTRAINT "repo_atlas_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "repo_atlas_jobs_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "repo_atlas_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "repo_atlas_jobs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "repo_atlas_jobs_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "repo_atlas_snapshots"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "idx_repo_atlas_job_repository_time" ON "repo_atlas_jobs"("repository_id", "created_at" DESC);
CREATE INDEX "idx_repo_atlas_job_workspace_time" ON "repo_atlas_jobs"("workspace_id", "created_at" DESC);
CREATE INDEX "idx_repo_atlas_job_status" ON "repo_atlas_jobs"("status", "updated_at");
CREATE UNIQUE INDEX "uq_repo_atlas_active_key" ON "repo_atlas_jobs"("active_key");
