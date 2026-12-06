# Clinic token app

Zero-dependency queue system for small Indian clinics. Patients book from
home or walk in, see their token and live wait estimate on their phone, and
the waiting-room TV shows the current token per doctor.

## Run locally

    node src/server.mjs        # http://localhost:8080

Demo logins: reception PIN 1234, Dr A. Sharma PIN 1111, Dr R. Iyer PIN 2222.

Pages: `/` home, `/book` patient self-booking, `/p/<id>` patient token view,
`/desk` reception, `/doctor` doctor screen, `/tv` waiting-room display.

## Test

    node --test test/*.test.mjs

## Deploy on Render (free)

1. Push this folder to a GitHub repo (private is fine).
2. In Render: New > Blueprint, pick the repo. render.yaml sets a free web
   service with a health check on /api/config.
3. Free tier: 750 instance-hours/month (enough for one 24/7 service),
   spins down after 15 idle minutes (~1 min cold start), local filesystem
   is ephemeral, so stored tokens are lost on redeploy/spin-down. For a
   demo that is acceptable; for a paying clinic move state to Postgres.

## Keep the queue across restarts (free)

Render's free disk is wiped on every restart. Set UPSTASH_REDIS_REST_URL and
UPSTASH_REDIS_REST_TOKEN (free Upstash Redis, no card) and the server saves
the state there (compressed) and restores it on boot. Without them it uses
the local file only.

## Design

DESIGN.md is the design brief - read it before any UI change. Agent skills
live in .claude/skills (impeccable, animate, review-animations).
