// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0

// End-to-end check of the charging server with a simulated OCPP 1.6J charger.
// Runs against a stack started with deploy/docker-compose.yml in auth mode
// localDev. Nothing here talks to a real charger.
//
//   EV_API=http://127.0.0.1:18080 OCPP_URL=ws://127.0.0.1:18082 \
//     node scripts/ocpp16-end-to-end.mjs
//
// What it proves:
//   1. a charger is registered with a generated password
//   2. it connects, boots and reports its connectors
//   3. an app user's token starts a charge remotely, meter values arrive,
//      a remote stop ends it and the energy is recorded
//   4. a blocked token cannot start a charge
//   5. a charger with a wrong password is refused at connection time

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const api = (process.env.EV_API ?? '').replace(/\/$/, '');
const ocppUrl = process.env.OCPP_URL ?? '';
if (!api || !ocppUrl) {
  console.error('Set EV_API and OCPP_URL');
  process.exit(2);
}
const tenantId = process.env.TENANT_ID ?? '1';
const simulator = fileURLToPath(new URL('./ocpp16-charger-simulator.mjs', import.meta.url));

const chargerId = `SIM-${randomBytes(3).toString('hex').toUpperCase()}`;
const idTag = `LGT${randomBytes(4).toString('hex').toUpperCase()}`;
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let token;
async function request(method, path, body) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

function startSimulator(password) {
  const child = spawn(process.execPath, [simulator], {
    env: { ...process.env, OCPP_URL: ocppUrl, CHARGER_ID: chargerId, CHARGER_PASSWORD: password, METER_SECONDS: '3' },
  });
  const lines = [];
  const onLine = (chunk) => {
    for (const line of String(chunk).split('\n').filter(Boolean)) {
      lines.push(line);
      if (process.env.VERBOSE) console.log('   sim:', line);
    }
  };
  child.stdout.on('data', onLine);
  child.stderr.on('data', onLine);
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const waitFor = async (pattern, seconds) => {
    for (let i = 0; i < seconds * 10; i++) {
      const hit = lines.find((l) => pattern.test(l));
      if (hit) return hit;
      await sleep(100);
    }
    return undefined;
  };
  return { child, lines, exited, waitFor };
}

async function main() {
  // Dev token (auth mode localDev only).
  const t = await request('POST', '/dev/token', { roles: ['admin'] });
  token = t.json?.accessToken;
  check('API hands out a dev token', !!token, `status ${t.status}`);
  if (!token) return;

  // 1. Register the charger; let the server generate the password.
  const reg = await request('POST', `/commands/registerChargingStation?tenantId=${tenantId}`, {
    ocppConnectionName: chargerId,
  });
  const password = reg.json?.payload?.password;
  check('charger registered with a generated password', reg.json?.success === true && !!password, `status ${reg.status}`);
  if (!password) return;

  // The app user's token.
  const auth = await request('PUT', `/commands/authorization?tenantId=${tenantId}`, {
    idToken: idTag,
    idTokenType: 'Central',
    status: 'Accepted',
  });
  check('app user token created', auth.json?.success === true, `status ${auth.status}`);

  // 2. Connect.
  const sim = startSimulator(password);
  check('charger connects and boots', !!(await sim.waitFor(/ ready$/, 60)));

  // 3. Remote start, meter values, remote stop.
  const start = await request(
    'POST',
    `/ocpp/1.6/evdriver/remoteStartTransaction?identifier=${chargerId}&tenantId=${tenantId}`,
    { connectorId: 1, idTag },
  );
  check('remote start sent', start.status === 200, `status ${start.status}`);
  const started = await sim.waitFor(/<= StartTransaction .*"transactionId":\d+/, 30);
  const transactionId = started ? Number(started.match(/"transactionId":(\d+)/)[1]) : undefined;
  check('charge started with a transaction id', !!transactionId && !/"status":"(?!Accepted)/.test(started), started?.slice(-120));

  await sleep(10_000);
  const meterCount = sim.lines.filter((l) => /-> MeterValues/.test(l)).length;
  check('meter values arrive while charging', meterCount >= 2, `${meterCount} sent`);

  const stop = await request(
    'POST',
    `/ocpp/1.6/evdriver/remoteStopTransaction?identifier=${chargerId}&tenantId=${tenantId}`,
    { transactionId },
  );
  check('remote stop sent', stop.status === 200, `status ${stop.status}`);
  const delivered = await sim.waitFor(/Wh delivered/, 30);
  check('charge stopped', !!delivered, delivered?.split('] ')[1]);

  await sleep(3000);
  const tx = await request(
    'GET',
    `/commands/transaction?ocppConnectionName=${chargerId}&transactionId=${transactionId}&tenantId=${tenantId}`,
  );
  const kwh = tx.json?.totalKwh;
  check('transaction stored with its energy', tx.status === 200 && Number(kwh) > 0 && tx.json?.isActive === false, `totalKwh ${kwh}, isActive ${tx.json?.isActive}`);

  // 4. Block the token; a new start must be refused.
  await request('PUT', `/commands/authorization?tenantId=${tenantId}`, {
    idToken: idTag,
    idTokenType: 'Central',
    status: 'Blocked',
  });
  await request(
    'POST',
    `/ocpp/1.6/evdriver/remoteStartTransaction?identifier=${chargerId}&tenantId=${tenantId}`,
    { connectorId: 2, idTag },
  );
  check('blocked token cannot charge', !!(await sim.waitFor(/start refused Blocked/, 30)));

  sim.child.kill('SIGINT');
  await Promise.race([sim.exited, sleep(5000)]);

  // 5. Wrong password.
  const intruder = startSimulator('Wrong-password-0123456789');
  const refused = await Promise.race([intruder.exited.then(() => true), sleep(15_000).then(() => false)]);
  check('charger with a wrong password is refused', refused && !intruder.lines.some((l) => / ready$/.test(l)));
  intruder.child.kill();
}

try {
  await main();
} catch (error) {
  check('run completed without an exception', false, error.message);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
