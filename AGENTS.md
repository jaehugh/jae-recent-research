# Agent Guide

## Purpose

Maintain Recent Research at `research.johnhughesai.com`.

## Rules

- Fetch only from fixed public endpoints. Never add arbitrary URL fetching.
- Do not automate logged-in consumer websites or store browser cookies.
- Keep query length, date range, item count, and upstream response sizes bounded.
- Preserve MIT attribution to `mvanhorn/last30days-skill`.
- Clearly distinguish active sources from source-launch links.
- Run tests, syntax checks, and the production build before deployment.
- Verify `/health`, `/api/capabilities`, and a live `/api/research` request after deployment.
- Never commit secrets.
