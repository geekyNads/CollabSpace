# CollabSpace — Upwork Portfolio

## Project title
CollabSpace | Team Delivery & GitHub Collaboration Platform

## Overview
CollabSpace is a full-stack collaboration product that brings workspace planning and open-source contribution workflows together. Teams can organize projects, tasks, outcomes, milestones, and task dependencies; maintainers can connect GitHub repositories and coordinate contributor access, issue discovery, and activity.

## My role
Product design, full-stack engineering, and technical implementation

## Skills and deliverables
- Full-stack web application development
- React and TypeScript interface
- Node.js/Express REST API
- PostgreSQL data modeling with Prisma
- Workspace and repository access controls
- GitHub OAuth/webhook integration
- Redis/BullMQ background processing
- Socket.IO real-time updates
- Automated unit, integration, and browser tests
- Docker-based deployment configuration

## Technologies
React, TypeScript, Vite, Tailwind CSS, React Router, Node.js, Express, Zod, PostgreSQL, Prisma, Redis, BullMQ, Socket.IO, Vitest, Playwright, Docker, GitHub Actions.

## Main features verified in source
- Workspace, project, task, outcome, milestone, and dependency management.
- Execution graph with dependency visualization and critical path support.
- GitHub repository connection and repository-scoped contributor workflows.
- Issue discovery, claims, pull request/review/activity synchronization, and in-app notifications.
- RepoAtlas source-grounded architecture maps with commit-pinned snapshots and optional Gemini descriptions.
- Workspace real-time events and background workers.

## Engineering challenges
The platform combines workspace permissions with repository-specific contributor access. Access checks are enforced server-side, while repository membership stays distinct from GitHub push permissions. Durable app state lives in PostgreSQL; Redis/BullMQ handles asynchronous jobs, and Socket.IO supports live updates. RepoAtlas bounds file traversal and validates graph paths against repository contents so generated descriptions cannot invent graph structure.

## Value to clients
CollabSpace demonstrates an end-to-end product that joins operational planning with GitHub collaboration. It is useful as a reference for teams needing multi-tenant workflows, clear access boundaries, asynchronous integrations, and a maintainable React/TypeScript plus Node/PostgreSQL architecture.

## Short Upwork description
Built CollabSpace, a full-stack team delivery and GitHub collaboration platform with workspace-scoped permissions, project/task planning, dependency graphs, contributor issue workflows, background synchronization, real-time updates, and source-grounded repository architecture maps.

## Screenshot captions
1. Workspace dashboard — a single view of active delivery work and team activity.
2. Project execution — organize tasks, outcomes, milestones, and dependencies.
3. Dependency graph — inspect how work connects and where the critical path runs.
4. GitHub repository — coordinate maintainers and contributors around real repository activity.
5. RepoAtlas — explore a commit-pinned map of verified source modules and imports.

## Recommended upload order
1. Dashboard
2. Repository overview
3. Project execution/task list
4. Dependency graph
5. RepoAtlas architecture map

## Screenshot status
Screenshots are included only when captured from the running application. Any missing image is documented in the portfolio README; no mockups are presented as product screenshots.
