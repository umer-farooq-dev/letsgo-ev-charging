// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0

// A charger that speaks OCPP 1.6J, for testing the charging server without
// hardware. It boots, reports its connectors, answers remote start and stop,
// and sends meter values while charging, the way a SUNTREE charger does.
//
// Every setting comes from the environment:
//   OCPP_URL        ws://127.0.0.1:18082 (the charger identity is appended)
//   CHARGER_ID      identity registered with /commands/registerChargingStation
//   CHARGER_PASSWORD  password returned by that registration; leave it out to
//                     connect like a charger that only takes a server address
//   CONNECTORS      number of guns (default 2)
//   POWER_KW        simulated charging power (default 44)
//   METER_SECONDS   seconds between meter values (default 5)
//
//   node scripts/ocpp16-charger-simulator.mjs

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    console.error(`Missing ${name}`);
    process.exit(2);
  }
  return value;
};

const url = `${env('OCPP_URL').replace(/\/$/, '')}/${env('CHARGER_ID')}`;
const chargerId = env('CHARGER_ID');
const password = process.env.CHARGER_PASSWORD;
const connectors = Number(env('CONNECTORS', '2'));
const powerKw = Number(env('POWER_KW', '44'));
const meterSeconds = Number(env('METER_SECONDS', '5'));

const log = (...args) => console.log(new Date().toISOString(), `[${chargerId}]`, ...args);

const ws = new WebSocket(url, {
  protocols: ['ocpp1.6'],
  headers: password
    ? { Authorization: `Basic ${Buffer.from(`${chargerId}:${password}`).toString('base64')}` }
    : {},
});

let nextId = 1;
const pending = new Map();
const sessions = new Map(); // connectorId -> { transactionId, meterWh, timer }
let meterWh = 1_000_000; // lifetime energy register, Wh

function call(action, payload) {
  const id = String(nextId++);
  ws.send(JSON.stringify([2, id, action, payload]));
  log('->', action, JSON.stringify(payload));
  return new Promise((resolve, reject) => pending.set(id, { action, resolve, reject }));
}

const reply = (id, payload) => ws.send(JSON.stringify([3, id, payload]));
const replyError = (id, code, text) => ws.send(JSON.stringify([4, id, code, text, {}]));
const status = (connectorId, value) =>
  call('StatusNotification', { connectorId, errorCode: 'NoError', status: value }).catch((e) =>
    log('status refused', e.message),
  );

async function startCharging(connectorId, idTag) {
  await status(connectorId, 'Preparing');
  const meterStart = meterWh;
  const res = await call('StartTransaction', {
    connectorId,
    idTag,
    meterStart,
    timestamp: new Date().toISOString(),
  });
  if (res.idTagInfo?.status !== 'Accepted') {
    log('start refused', res.idTagInfo?.status);
    await status(connectorId, 'Available');
    return;
  }
  const session = { transactionId: res.transactionId, meterStart };
  session.timer = setInterval(() => {
    meterWh += Math.round((powerKw * 1000 * meterSeconds) / 3600);
    call('MeterValues', {
      connectorId,
      transactionId: session.transactionId,
      meterValue: [
        {
          timestamp: new Date().toISOString(),
          sampledValue: [
            { value: String(meterWh), measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
            { value: String(powerKw * 1000), measurand: 'Power.Active.Import', unit: 'W' },
          ],
        },
      ],
    }).catch((e) => log('meter values refused', e.message));
  }, meterSeconds * 1000);
  sessions.set(connectorId, session);
  await status(connectorId, 'Charging');
}

async function stopCharging(connectorId, reason) {
  const session = sessions.get(connectorId);
  if (!session) return;
  clearInterval(session.timer);
  sessions.delete(connectorId);
  await call('StopTransaction', {
    transactionId: session.transactionId,
    meterStop: meterWh,
    timestamp: new Date().toISOString(),
    reason,
  });
  log(`session ${session.transactionId}: ${meterWh - session.meterStart} Wh delivered`);
  await status(connectorId, 'Finishing');
  await status(connectorId, 'Available');
}

function handleCall(id, action, payload) {
  log('<-', action, JSON.stringify(payload));
  switch (action) {
    case 'RemoteStartTransaction': {
      const connectorId = payload.connectorId ?? 1;
      if (sessions.has(connectorId) || connectorId < 1 || connectorId > connectors) {
        return reply(id, { status: 'Rejected' });
      }
      reply(id, { status: 'Accepted' });
      return void startCharging(connectorId, payload.idTag).catch((e) => log('start failed', e.message));
    }
    case 'RemoteStopTransaction': {
      const entry = [...sessions].find(([, s]) => s.transactionId === payload.transactionId);
      if (!entry) return reply(id, { status: 'Rejected' });
      reply(id, { status: 'Accepted' });
      return void stopCharging(entry[0], 'Remote').catch((e) => log('stop failed', e.message));
    }
    case 'UnlockConnector':
      return reply(id, { status: 'Unlocked' });
    case 'Reset':
      return reply(id, { status: 'Accepted' });
    case 'ChangeAvailability':
    case 'ChangeConfiguration':
    case 'ClearCache':
      return reply(id, { status: 'Accepted' });
    case 'GetConfiguration':
      return reply(id, { configurationKey: [], unknownKey: payload.key ?? [] });
    case 'TriggerMessage':
      reply(id, { status: 'Accepted' });
      if (payload.requestedMessage === 'Heartbeat') call('Heartbeat', {});
      if (payload.requestedMessage === 'StatusNotification') {
        for (let c = 0; c <= connectors; c++) status(c, sessions.has(c) ? 'Charging' : 'Available');
      }
      return;
    default:
      return replyError(id, 'NotImplemented', `${action} is not simulated`);
  }
}

ws.onopen = () => boot().catch((e) => log('boot failed', e.message));

async function boot() {
  log('connected, protocol', ws.protocol);
  const boot = await call('BootNotification', {
    chargePointVendor: 'SUNTREE-SIM',
    chargePointModel: 'SSJ5E-60-SIM',
    chargePointSerialNumber: `SIM-${chargerId}`,
    firmwareVersion: 'sim-1.0',
  });
  if (boot.status !== 'Accepted') {
    log('boot not accepted:', boot.status);
    return;
  }
  setInterval(
    () => call('Heartbeat', {}).catch((e) => log('heartbeat refused', e.message)),
    Math.max(10, boot.interval || 60) * 1000,
  );
  for (let c = 0; c <= connectors; c++) await status(c, 'Available');
  log('ready');
}

ws.onmessage = ({ data }) => {
  const [type, id, a, b] = JSON.parse(String(data));
  if (type === 2) return handleCall(id, a, b);
  const waiter = pending.get(id);
  if (!waiter) return;
  pending.delete(id);
  if (type === 3) {
    log('<=', waiter.action, JSON.stringify(a));
    waiter.resolve(a);
  } else {
    log('<= error', waiter.action, a, b);
    waiter.reject(new Error(`${a}: ${b}`));
  }
};

ws.onerror = (event) => log('error', event.message ?? event.type);
ws.onclose = (event) => {
  log('closed', event.code, event.reason);
  process.exit(event.code === 1000 ? 0 : 1);
};

process.on('SIGINT', () => ws.close(1000, 'stopped'));
