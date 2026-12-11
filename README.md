<div align="center">

# LetsGo EV Charging

**The charging platform behind LetsGo's electric vehicle stations**

OCPP 1.6J · OCPP 2.0.1 · Secure WebSocket · LetsGo wallet · RFID · Live monitoring

</div>

---

LetsGo runs a ride-hailing service and an electric fleet in Burkina Faso, together with its own charging stations. **LetsGo EV Charging** connects every one of those chargers to the LetsGo platform. Customers and drivers find a free charger, start a charge from the LetsGo app or with an RFID card, follow it live and pay from their LetsGo wallet. The LetsGo team runs the whole network, prices included, from the LetsGo admin panel they already use.

This repository holds the **charging server**: the part that speaks OCPP with the chargers, keeps track of every connector and session, and gives the LetsGo admin a private API to control them.

## Table of Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Charging session lifecycle](#charging-session-lifecycle)
- [Supported chargers](#supported-chargers)
- [Repository structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Running the server](#running-the-server)
- [Configuration](#configuration)
- [Connecting a charger](#connecting-a-charger)
- [HTTP API](#http-api)
- [Roles and permissions](#roles-and-permissions)
- [Security](#security)
- [Development](#development)
- [Roadmap](#roadmap)
- [License](#license)

## Features

### For people who charge
- Map of LetsGo stations with free connectors shown live
- Start a charge by scanning the QR code on the charger, or with an RFID card
- Live energy, duration and cost while charging, and stop at any time
- Payment from the LetsGo wallet; drivers can also pay from their earnings
- Notifications when charging starts and ends, and a full history with receipts

### For the LetsGo team
- Stations, chargers and connectors with their live status on a map
- Prices per kWh, per minute or per session, by time of day and by customer type, changed at any time without an app release
- Every charging session with energy, duration, amount and payment state
- RFID cards linked to LetsGo accounts, blocked or unblocked in one click
- Remote start, stop, reset and unlock
- Alerts when a charger goes offline or reports a fault
- Revenue reports by day, week, month and station, with Excel export

### Under the hood
- OCPP 1.6J and 2.0.1 over WebSocket, with every message validated against the official schemas before it is sent or accepted
- Asynchronous processing through a message broker, so a slow charger never blocks the others
- PostgreSQL (with PostGIS for station locations) as the single source of truth
- A generated OpenAPI specification for the whole HTTP API
- Role-based permissions on every API route

## How it works

1. A **charger** opens a secure WebSocket to the charging server and keeps it open. Over it the charger reports its status, the meter values of each connector and the start and end of every session.
2. The **charging server** validates each message, stores what it learns and answers the charger. It also sends commands to chargers when the LetsGo admin asks for them: start, stop, unlock, reset, change configuration.
3. The **LetsGo admin** is the only client of the charging server's API. It holds users, wallets, prices and reports, and turns a tap in the app into a remote start on the right connector.
4. The **LetsGo apps** never talk to a charger directly. They talk to the LetsGo admin, as they do for rides.

## Architecture

```text
┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────┐
│  LetsGo customer app │   │   LetsGo driver app  │   │  RFID cards  │
└──────────┬───────────┘   └──────────┬───────────┘   └──────┬───────┘
           │ HTTPS                    │ HTTPS                │ (at the charger)
           ▼                          ▼                      │
┌─────────────────────────────────────────────────────┐      │
│                  LetsGo admin & API                 │      │
│   users · wallet · prices · sessions · reports      │      │
└──────────────────────────┬──────────────────────────┘      │
                           │ private REST API (127.0.0.1)    │
                           ▼                                 │
┌─────────────────────────────────────────────────────┐      │
│               LetsGo charging server                │      │
│     OCPP router · message handlers · REST API       │      │
└──────┬───────────────────┬──────────────────────┬───┘      │
       │                   │                      ▲          │
       ▼                   ▼                      │ wss://   │
┌──────────────┐   ┌───────────────┐   ┌──────────┴──────────▼───────┐
│  RabbitMQ    │   │  PostgreSQL   │   │          Chargers           │
│  (internal)  │   │  + PostGIS    │   │  OCPP 1.6J / 2.0.1 over TLS │
└──────────────┘   └───────────────┘   └─────────────────────────────┘
```

- **Web server (nginx)** in front of everything terminates TLS. Chargers reach the server only through `wss://`.
- **RabbitMQ** carries messages between the router and the processing modules. It is never reachable from outside the server.
- **PostgreSQL** stores stations, connectors, sessions, meter values and authorizations.

## Charging session lifecycle

```text
 App / RFID            LetsGo admin              Charging server            Charger
     │  start request      │                            │                       │
     │────────────────────>│  check balance & price     │                       │
     │                     │  remote start  ───────────>│  RemoteStartTransaction│
     │                     │                            │──────────────────────>│
     │                     │                            │  StartTransaction     │
     │                     │                            │<──────────────────────│
     │                     │                            │  MeterValues (kWh)    │
     │   live energy/cost  │<───── session data ────────│<──────────────────────│
     │<────────────────────│                            │                       │
     │  stop               │  remote stop  ────────────>│  RemoteStopTransaction│
     │────────────────────>│                            │──────────────────────>│
     │                     │                            │  StopTransaction      │
     │   receipt           │  final cost, wallet debit  │<──────────────────────│
     │<────────────────────│<───── session closed ──────│                       │
```

Each session is billed exactly once, from the final meter reading and the price in force, even if a charger repeats a message.

## Supported chargers

| Protocol | Status |
|---|---|
| OCPP 1.6J | Supported. Reference charger: SUNTREE SSJ5E-60 (DC and AC) |
| OCPP 2.0.1 | Supported |

Each charger connects with its own identity and password over TLS (OCPP security profile 1 behind TLS). Chargers that are not registered first are refused.

## Repository structure

```text
letsgo-ev-charging/
├── deploy/                 # LetsGo server stack: compose file, environment template, WebSocket settings
├── apps/
│   └── ocpp-server/        # The charging server: entry point, configuration, migrations, roles
├── packages/
│   ├── types/              # Shared types, enums and OCPP schemas
│   ├── base/               # Shared interfaces, configuration loader, utilities
│   ├── dal/                # Data access: models, repositories, mappers
│   └── ocpp/               # OCPP handlers, modules, HTTP API and transport
├── scripts/                # Development helpers
├── package.json            # Workspace scripts
└── pnpm-workspace.yaml     # Workspace definition
```

Other folders under `apps/` are development tools and are not part of the LetsGo deployment.

## Prerequisites

- **Docker** 20.10 or newer, with Compose
- **nginx** (or another web server) for TLS in front of the stack
- For development: **Node.js** 24.16 or newer and **pnpm** (version pinned in `package.json`)

## Installation

```bash
git clone https://github.com/umer-farooq-dev/letsgo-ev-charging.git
cd letsgo-ev-charging
pnpm install
pnpm run build
```

## Running the server

```bash
cp deploy/.env.example deploy/.env          # then fill in every value
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
docker compose --env-file deploy/.env -f deploy/docker-compose.yml ps
```

The stack starts three services: the charging server, PostgreSQL and RabbitMQ. Database migrations run on start.

Put the web server in front of it:

| Public address | Forwards to | Notes |
|---|---|---|
| `wss://<charging host>/` | `127.0.0.1:$EV_WS_PORT` | WebSocket upgrade on, long read timeout |
| none | `127.0.0.1:$EV_API_PORT` | Private API, used only by the LetsGo admin on the same server |

The API documentation (OpenAPI) is served on the private API port at `/docs`.

## Configuration

All values live in `deploy/.env`. A missing value stops the start; nothing falls back to a default password.

| Variable | Purpose |
|---|---|
| `EV_AUTH_MODE` | API authentication: `jwt` in production, `localDev` only while the API is private |
| `EV_API_PORT` | Private API port, bound to 127.0.0.1 |
| `EV_WS_PORT` | Charger WebSocket port, bound to 127.0.0.1 |
| `EV_MAX_CALL_SECONDS` | How long to wait for a charger's answer |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Charging database |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | Internal message broker |

Charger WebSocket settings (security profile, accepted protocols, unknown chargers) are in `deploy/websocket-servers.json`. Business values such as prices, stations and RFID cards are managed in the LetsGo admin, never in code.

## Connecting a charger

1. Register the charger in the LetsGo admin with its identity and set its password.
2. On the charger's screen set the OCPP server address to `wss://<charging host>/<charger identity>`, the protocol to OCPP 1.6J and the same password.
3. The charger appears online with one entry per connector. Its status, meter values and sessions arrive automatically.

## HTTP API

The private API has three surfaces:

| Prefix | Use | Example |
|---|---|---|
| `/ocpp/<version>/<module>/<action>` | Send an OCPP message to one or more chargers | `POST /ocpp/1.6/evdriver/remoteStartTransaction?identifier=STATION-1` |
| `/commands/<command>` | Operations that are more than one OCPP message | `POST /commands/setStationPassword` |
| `/ocpprouter/<resource>` | Router administration: connections, WebSocket servers | `DELETE /ocpprouter/connection` |

A successful response means the command was sent to the charger. The charger's answer comes back over its WebSocket and is stored, or is posted to a callback URL when one is given. Every request body is validated against the OCPP schema for that version.

## Roles and permissions

Every API route has a permission, and roles group permissions. Role definitions are read from a seed file and reloaded on an interval, so a role can change without a restart or a release. `GET /permissions` lists every permission the running server exposes; `GET /permissions/user` returns the caller's own.

## Security

- The API and the charger port listen on `127.0.0.1` only. TLS is terminated by the web server.
- The database and the message broker have no published ports.
- Every credential comes from `deploy/.env`, which is never committed. Generate passwords with `openssl rand -base64 32`.
- Chargers authenticate individually; unknown chargers are refused.
- Before production the API runs with `EV_AUTH_MODE=jwt`.
- No hardcoded values: prices, addresses, ports and keys live in the admin, the database or the environment.
- GitHub secret scanning and push protection are enabled on this repository.

Found a security issue? Contact the LetsGo team privately instead of opening a public issue.

## Development

```bash
pnpm install          # install workspace dependencies
pnpm run build        # build every package
pnpm test             # run the test suites
pnpm run lint         # lint and format checks
```

Work happens on short branches merged through pull requests. Secrets never enter a commit; check `git status` before every commit.

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundation: repository, security, server stack | In progress |
| 1 | First real charger connected end to end | Next |
| 2 | EV Charging section in the LetsGo admin | Planned |
| 3 | Billing through the LetsGo wallet | Planned |
| 4 | Charging in the LetsGo customer and driver apps | Planned |
| 5 | Live test on every station | Planned |
| 6 | Production launch | Planned |

## License

Apache License 2.0. See [LICENSE](LICENSE).

© 2026 LetsGo
