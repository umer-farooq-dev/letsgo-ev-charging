# Running LetsGo EV charging on a server

Based on CitrineOS v2.1.0 (Apache 2.0, see LICENSE and LICENSES/).

## First start
1. `cp deploy/.env.example deploy/.env` and fill in every value. Passwords: `openssl rand -base64 32`.
2. `docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build`
3. Put the web server in front of it:
   - `wss://<ocpp host>/` → `127.0.0.1:$CITRINE_WS_PORT` (WebSocket upgrade on, long read timeout).
   - The API (`127.0.0.1:$CITRINE_API_PORT`) stays private. Only the LetsGo admin on the same server calls it.

## Chargers
- Security profile 1: each charger connects with its own ID and a basic-auth password, over TLS from the web server.
- Unknown chargers are refused. Register a charger before pointing it at the server.
- Protocols offered: OCPP 1.6 and 2.0.1.

## Before production
- Set `CITRINE_AUTH_MODE=jwt` with a real issuer. In `localDev` the API hands out admin tokens to anyone who reaches it.
- Backups of `deploy/data/postgresql`.

## Never in Git
`deploy/.env`, `deploy/data/`, certificates and keys, database dumps. `.gitignore` covers them; check `git status` before every commit.
