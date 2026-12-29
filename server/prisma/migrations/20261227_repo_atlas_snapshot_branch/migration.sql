ALTER TABLE "repo_atlas_snapshots"
ADD COLUMN "branch_name" VARCHAR(200);

UPDATE "repo_atlas_snapshots" AS snapshot
SET "branch_name" = repository."default_branch"
FROM "github_repositories" AS repository
WHERE snapshot."repository_id" = repository."id"
  AND snapshot."branch_name" IS NULL;

UPDATE "repo_atlas_snapshots" AS snapshot
SET "branch_name" = job."branch_name"
FROM "repo_atlas_jobs" AS job
WHERE snapshot."repository_id" IS NULL
  AND job."snapshot_id" = snapshot."id"
  AND job."branch_name" IS NOT NULL;

CREATE INDEX "idx_repo_atlas_public_snapshot_branch"
ON "repo_atlas_snapshots"("owner_login", "repository_name", "branch_name", "created_at" DESC);
