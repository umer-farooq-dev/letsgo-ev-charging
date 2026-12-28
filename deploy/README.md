# Running LetsGo EV Charging on a server


## First start
1. `cp deploy/.env.example deploy/.env` and fill in every value. Passwords: `openssl rand -base64 32`.
2. `docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build`
3. Put the web server in front of it:
   - `wss://<ocpp host>/` → `127.0.0.1:$EV_WS_PORT` (WebSocket upgrade on, long read timeout).
   - The API (`127.0.0.1:$EV_API_PORT`) stays private. Only the LetsGo admin on the same server calls it.

## Chargers
- Security profile 1: each charger connects with its own ID and a basic-auth password, over TLS from the web server.
- Chargers whose screen only takes a server address (no password field) use the second listener on `EV_WS_OPEN_PORT`, which has no password. The secret is the address itself: generate one with `openssl rand -hex 24`, keep it only in the web server configuration, and forward just that path:
  - `wss://<ocpp host>/<secret>/<charge point id>` to `127.0.0.1:$EV_WS_OPEN_PORT/<charge point id>` (strip `/<secret>`, WebSocket upgrade on, long read timeout).
  - On the charger screen enter `wss://<ocpp host>/<secret>/`; the charger adds its own ID.
  - Anyone with the secret and a registered charger ID could pose as that charger, so keep the secret off screenshots and change it if it leaks (then update every charger screen).
- Unknown chargers are refused. Register a charger before pointing it at the server.
- Protocols offered: OCPP 1.6 and 2.0.1.

## Before production
- Set `EV_TOKEN_SECRET` (`echo "ev_$(openssl rand -hex 32)"`; the `ev_` start keeps it a string) and the same value as `EV_CHARGING_TOKEN_SECRET` in the admin's `.env`. Without it, anyone who reaches the API could get an admin token. (`jwt` mode with an identity server remains possible later.)
- Backups of `deploy/data/postgresql`.

## Never in Git
`deploy/.env`, `deploy/data/`, certificates and keys, database dumps. `.gitignore` covers them; check `git status` before every commit.
