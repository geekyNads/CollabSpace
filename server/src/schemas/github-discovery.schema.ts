import { z } from "zod";
import { ISSUE_PROGRAMS } from "../lib/issue-programs.js";

export const IssueSearchQuerySchema = z.object({
  tab: z.enum([
    "for-you",
    "explore",
    "unassigned",
    "my-repositories",
    "contributing",
    "assigned-to-me",
    "saved",
  ]).optional().default("for-you"),
  query: z.string().max(200).optional().default(""),
  language: z.string().max(60).optional().default(""),
  label: z.string().max(100).optional().default(""),
  difficulty: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED", "ALL"]).optional().default("ALL"),
  assignment: z.enum(["unassigned", "assigned-me", "assigned-other", "all"]).optional().default("all"),
  relationship: z.enum([
    "all",
    "my-repos",
    "contributing",
    "contributed-previously",
    "external",
  ]).optional().default("all"),
  program: z.enum(["all", ...ISSUE_PROGRAMS, "untagged"]).optional().default("all"),
  sort: z.enum([
    "best-match",
    "updated",
    "recent",
    "oldest",
    "comments",
    "reactions",
    "easiest",
    "hardest",
    "learning-value",
  ]).optional().default("best-match"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const UpdateContributorProfileSchema = z.object({
  technologies: z.array(z.string().trim().min(1).max(60)).max(30),
  topics: z.array(z.string().trim().min(1).max(60)).max(30),
  experience_level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]),
  learning_goals: z.array(z.string().trim().min(1).max(60)).max(20),
  preferred_issue_types: z.array(z.string().trim().min(1).max(60)).max(20),
  experience_summary: z.string().max(1000).optional().nullable(),
});

export const SaveGithubIssueSchema = z.object({
  issue_key: z.string().min(3).max(255),
  github_id: z.string().max(64).optional().nullable(),
  repository_owner: z.string().min(1).max(255),
  repository_name: z.string().min(1).max(255),
  repository_full_name: z.string().min(3).max(255),
  number: z.number().int().min(1),
  title: z.string().min(1).max(500),
  body_snippet: z.string().max(2000).optional().nullable(),
  html_url: z.string().url().max(1000),
  state: z.string().max(16).optional().default("open"),
  language: z.string().max(100).optional().nullable(),
  labels: z.array(z.object({
    name: z.string(),
    color: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
  })).optional().default([]),
  author_login: z.string().max(255).optional().nullable(),
  author_avatar_url: z.string().url().optional().nullable(),
  comments_count: z.number().int().min(0).optional().default(0),
  reactions_count: z.number().int().min(0).optional().default(0),
  is_assigned: z.boolean().optional().default(false),
  match_reason: z.string().max(500).optional().nullable(),
});

export const IssueFeedbackSchema = z.object({
  issue_key: z.string().min(3).max(255),
  feedback_type: z.enum(["NOT_RELEVANT", "HIDDEN", "SAVED", "THUMBS_UP", "THUMBS_DOWN"]),
  reason: z.string().max(300).optional().nullable(),
});
