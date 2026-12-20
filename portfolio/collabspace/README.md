# CollabSpace Portfolio Deliverables

This folder contains an Upwork-ready project write-up, a source-verified technical report, and screenshots captured from the running local application.

- `portfolio-details.md`: title, overview, role, skills, features, challenges, short description, captions, and recommended image order.
- `technical-report.md`: architecture, data model, security, API, integrations, jobs, realtime, tests, and deployment.
- `screenshots/`: genuine browser captures only. Screens that require unavailable credentials are not fabricated; see the portfolio details for limitations.

To run locally, follow the repository README and configure `server/.env` from `server/.env.example`. PostgreSQL is required. Redis is needed for background workers and shared realtime. GitHub OAuth and external integrations require provider credentials.
