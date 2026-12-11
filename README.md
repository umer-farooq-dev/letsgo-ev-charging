# LetsGo EV Charging

The charging platform behind LetsGo's electric vehicle stations in Burkina Faso.

LetsGo runs electric cars and its own charging stations. This system connects every charger to LetsGo, so that drivers and customers can find a free charger, start a charge from the LetsGo app or an RFID card, follow it live and pay from their LetsGo wallet, while the LetsGo team runs the whole network from the LetsGo admin panel.

---

## What it does

**For people who charge**
- Map of LetsGo stations with the free connectors shown live
- Start a charge by scanning the QR code on the charger, or with an RFID card
- Live energy, time and cost during the charge, and stop at any time
- Payment from the LetsGo wallet; drivers can also pay from their earnings
- Notifications when charging starts and ends, and a history with receipts

**For the LetsGo team** (inside the existing LetsGo admin panel)
- Stations, chargers and connectors with their live status on a map
- Prices per kWh, per minute or per session, by time of day and by customer type, changed at any time without an app update
- Every charging session with energy, duration and amount
- RFID cards linked to LetsGo accounts, blocked or unblocked in one click
- Remote start, stop, reset and unlock
- Alerts when a charger goes offline or reports a fault
- Revenue reports by day, week, month and station, with Excel export

---

## How it fits together

```
 LetsGo customer app ─┐
 LetsGo driver app  ──┼──>  LetsGo admin & API  ──>  Charging server  <── OCPP 1.6J / 2.0.1 ──  Chargers
 RFID cards  ─────────┘     (wallet, prices,          (this repository)      over secure WebSocket
                             users, reports)
```

- **Chargers** keep a secure WebSocket connection to the charging server and report their status, meter values and sessions over OCPP.
- **The charging server** (this repository) speaks OCPP to the chargers and exposes a private API for remote commands and session data.
- **The LetsGo admin** is the only client of that API. It holds users, wallets, prices and reports, and is what the apps talk to.

## Supported chargers

| Protocol | Status |
|---|---|
| OCPP 1.6J | Supported. First target: SUNTREE SSJ5E-60 (DC and AC) |
| OCPP 2.0.1 | Supported |

Chargers connect with their own ID and password over TLS. Unknown chargers are refused.

---

## Security

- The API and the charger port listen on `127.0.0.1` only; the web server in front terminates TLS.
- The database and the message broker are never published outside the server.
- Every credential comes from `deploy/.env`, which is never committed. A missing value stops the start instead of falling back to a default.
- No hardcoded values: prices, addresses, ports and keys live in the admin, the database or the environment.
- GitHub secret scanning and push protection are enabled on this repository.

Found a security issue? Please contact the LetsGo team privately rather than opening a public issue.

---

## Running it

Requirements: Docker with Compose, and a web server (nginx) for TLS.

```bash
cp deploy/.env.example deploy/.env      # fill in every value
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
```

Then proxy `wss://<your OCPP host>/` to `127.0.0.1:$CITRINE_WS_PORT`. Details in [deploy/README.md](deploy/README.md).

### Configuration

| Variable | Purpose |
|---|---|
| `CITRINE_AUTH_MODE` | API authentication. `jwt` in production |
| `CITRINE_API_PORT` | Private API port on 127.0.0.1 |
| `CITRINE_WS_PORT` | Charger WebSocket port on 127.0.0.1 |
| `CITRINE_MAX_CALL_SECONDS` | How long to wait for a charger's answer |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Charging database |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | Internal message broker |

### Development

```bash
pnpm install
pnpm build
pnpm test
```

Node.js and pnpm versions are pinned in `package.json`.

---

## Repository layout

| Path | Contents |
|---|---|
| `deploy/` | Server stack used by LetsGo: compose file, environment template, charger WebSocket settings |
| `apps/ocpp-server/` | The charging server |
| `packages/` | OCPP handling, data access, shared types and utilities |
| `apps/` (others) | Optional tools not used in the LetsGo deployment |

---

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundation: repository, security, server stack | In progress |
| 1 | First real charger connected end to end | Next |
| 2 | EV Charging section in the LetsGo admin | Planned |
| 3 | Billing through the LetsGo wallet | Planned |
| 4 | Charging in the LetsGo customer and driver apps | Planned |
| 5 | Live test on all stations | Planned |
| 6 | Production launch | Planned |

---

## License

Licensed under the Apache License 2.0, see [LICENSE](LICENSE). Built on the open-source CitrineOS charging station management system; original copyright notices are kept in the source files as the license requires.

© 2026 LetsGo
