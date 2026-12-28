// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { DevTokenEndpoint } from '@/apis/authorization/dev/dev-token-endpoint.js';
import { DevKeyPair } from '@/apis/authorization/dev/dev-key-pair.js';

const SECRET = 'a-long-enough-secret-for-the-token-endpoint-0123';

function endpoint(tokenSecret?: string): DevTokenEndpoint {
  const config = { auth: { localDev: { roles: ['admin'], tokenTtlSeconds: 60, tokenSecret } } };
  const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, getSubLogger: () => logger };
  return new DevTokenEndpoint({ logger, config, devKeyPair: new DevKeyPair() } as never);
}

function request(headers: Record<string, string> = {}): FastifyRequest<{ Body: object }> {
  return { headers, body: {} } as unknown as FastifyRequest<{ Body: object }>;
}

describe('DevTokenEndpoint', () => {
  it('mints a token without a secret configured', async () => {
    await expect(endpoint().handle(request())).resolves.toHaveProperty('accessToken');
  });

  it('refuses a missing or wrong secret when one is configured', async () => {
    await expect(endpoint(SECRET).handle(request())).rejects.toThrow();
    await expect(endpoint(SECRET).handle(request({ 'x-token-secret': 'wrong' }))).rejects.toThrow();
  });

  it('mints a token with the right secret', async () => {
    await expect(endpoint(SECRET).handle(request({ 'x-token-secret': SECRET }))).resolves.toHaveProperty('accessToken');
  });
});
