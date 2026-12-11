// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TENANT_ID } from '@citrineos/base';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GetSessionsEndpoint } from '@/apis/commands/get-sessions-endpoint.js';
import { createTestContainer, getTestInstance } from '@test/test-container.js';
import { mountEndpoint, type MountedEndpoint } from '@test/providers/endpoint-harness.js';

describe('GetSessionsEndpoint', () => {
  const { container } = createTestContainer();
  let readTransactionsForSync: ReturnType<typeof vi.fn>;
  let mounted: MountedEndpoint;

  beforeEach(async () => {
    vi.clearAllMocks();
    readTransactionsForSync = vi.fn().mockResolvedValue([
      {
        transactionId: '7',
        isActive: false,
        station: { ocppConnectionName: 'LG-S1-DC1' },
        connector: { connectorId: 2 },
        authorization: { idToken: 'A1B2C3D4' },
        startTime: '2026-12-11T10:00:00.000Z',
        endTime: new Date('2026-12-11T10:40:00.000Z'),
        meterStart: '1000000',
        totalKwh: '12.345',
        stoppedReason: 'Remote',
      },
    ]);
    const endpoint = getTestInstance(container, GetSessionsEndpoint, {
      transactionRepository: { readTransactionsForSync },
    });
    mounted = await mountEndpoint(endpoint, GetSessionsEndpoint.route);
  });

  const get = (query: string) =>
    mounted.server.inject({ method: 'GET', url: `/commands/sessions?tenantId=${DEFAULT_TENANT_ID}&${query}` });

  it('returns each session with its charger, gun, idTag and energy as plain values', async () => {
    const response = await get('since=2026-12-11T00:00:00Z');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        transactionId: '7',
        ocppConnectionName: 'LG-S1-DC1',
        connectorId: 2,
        idToken: 'A1B2C3D4',
        isActive: false,
        startTime: '2026-12-11T10:00:00.000Z',
        endTime: '2026-12-11T10:40:00.000Z',
        meterStartWh: 1000000,
        totalKwh: 12.345,
        stoppedReason: 'Remote',
      },
    ]);
    const [tenantId, since, limit] = readTransactionsForSync.mock.calls[0];
    expect(tenantId).toBe(DEFAULT_TENANT_ID);
    expect(since.toISOString()).toBe('2026-12-11T00:00:00.000Z');
    expect(limit).toBe(500);
  });

  it('caps the page size', async () => {
    await get('since=2026-12-11T00:00:00Z&limit=100000');

    expect(readTransactionsForSync.mock.calls[0][2]).toBe(500);
  });

  it('refuses a since that is not a date', async () => {
    const response = await get('since=yesterday');

    expect(response.statusCode).toBe(400);
    expect(readTransactionsForSync).not.toHaveBeenCalled();
  });
});
