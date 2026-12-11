// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TENANT_ID } from '@citrineos/base';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GetStationStatusEndpoint } from '@/apis/commands/get-station-status-endpoint.js';
import { createTestContainer, getTestInstance } from '@test/test-container.js';
import { mountEndpoint, type MountedEndpoint } from '@test/providers/endpoint-harness.js';

describe('GetStationStatusEndpoint', () => {
  const { container } = createTestContainer();
  let readChargingStationByOcppConnectionName: ReturnType<typeof vi.fn>;
  let readConnectorsByStationId: ReturnType<typeof vi.fn>;
  let mounted: MountedEndpoint;

  beforeEach(async () => {
    vi.clearAllMocks();
    readChargingStationByOcppConnectionName = vi.fn(async (_tenant: number, name: string) =>
      name === 'LG-S1-DC1'
        ? { ocppConnectionName: name, isOnline: true, latestOcppMessageTimestamp: '2026-12-11T10:00:00.000Z' }
        : undefined,
    );
    readConnectorsByStationId = vi.fn().mockResolvedValue([
      { connectorId: 2, status: 'Charging', errorCode: 'NoError', timestamp: '2026-12-11T09:59:00.000Z' },
      { connectorId: 1, status: 'Available', errorCode: 'NoError', timestamp: '2026-12-11T09:00:00.000Z' },
    ]);
    const endpoint = getTestInstance(container, GetStationStatusEndpoint, {
      chargingStationRepository: { readChargingStationByOcppConnectionName },
      connectorRepository: { readConnectorsByStationId },
    });
    mounted = await mountEndpoint(endpoint, GetStationStatusEndpoint.route);
  });

  const get = (names: string) =>
    mounted.server.inject({
      method: 'GET',
      url: `/commands/stationStatus?tenantId=${DEFAULT_TENANT_ID}&ocppConnectionNames=${names}`,
    });

  it('reports each charger with its guns in order, and unknown chargers as unknown', async () => {
    const response = await get('LG-S1-DC1,NOPE,LG-S1-DC1');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        ocppConnectionName: 'LG-S1-DC1',
        known: true,
        isOnline: true,
        lastSeenAt: '2026-12-11T10:00:00.000Z',
        connectors: [
          { connectorId: 1, status: 'Available', errorCode: 'NoError', since: '2026-12-11T09:00:00.000Z' },
          { connectorId: 2, status: 'Charging', errorCode: 'NoError', since: '2026-12-11T09:59:00.000Z' },
        ],
      },
      { ocppConnectionName: 'NOPE', known: false, isOnline: false, lastSeenAt: null, connectors: [] },
    ]);
    expect(readChargingStationByOcppConnectionName).toHaveBeenCalledTimes(2);
  });
});
