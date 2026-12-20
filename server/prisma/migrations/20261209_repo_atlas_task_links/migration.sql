CREATE TABLE "repo_atlas_task_links" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "issue_id" UUID NOT NULL,
  "created_by" UUID NOT NULL,
  "module_id" VARCHAR(255) NOT NULL,
  "file_path" VARCHAR(500) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "repo_atlas_task_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "repo_atlas_task_links_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "github_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "repo_atlas_task_links_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_repo_atlas_issue_file_link" ON "repo_atlas_task_links"("issue_id", "file_path");
CREATE INDEX "idx_repo_atlas_task_link_creator" ON "repo_atlas_task_links"("created_by", "created_at" DESC);
