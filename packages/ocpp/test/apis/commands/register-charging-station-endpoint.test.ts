// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TENANT_ID } from '@citrineos/base';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RegisterChargingStationEndpoint } from '@/apis/commands/register-charging-station-endpoint.js';
import { isValidPassword } from '@/services/index.js';
import { createTestContainer, getTestInstance } from '@test/test-container.js';
import { mountEndpoint, type MountedEndpoint } from '@test/providers/endpoint-harness.js';

const URL = '/commands/registerChargingStation';
const A_VALID_PASSWORD = 'Abcdef0123456789';

describe('RegisterChargingStationEndpoint', () => {
  const { container } = createTestContainer();

  let createOrUpdateChargingStation: ReturnType<typeof vi.fn>;
  let provisionVariableAttributes: ReturnType<typeof vi.fn>;
  let mounted: MountedEndpoint;

  beforeEach(async () => {
    vi.clearAllMocks();
    createOrUpdateChargingStation = vi.fn().mockResolvedValue({});
    provisionVariableAttributes = vi.fn().mockResolvedValue([]);
    const endpoint = getTestInstance(container, RegisterChargingStationEndpoint, {
      deviceModelService: { provisionVariableAttributes },
      chargingStationRepository: { createOrUpdateChargingStation },
    });
    mounted = await mountEndpoint(endpoint, RegisterChargingStationEndpoint.route);
  });

  const post = (body: Record<string, unknown>) =>
    mounted.server.inject({
      method: 'POST',
      url: `${URL}?tenantId=${DEFAULT_TENANT_ID}`,
      payload: body,
    });

  const storedPassword = () =>
    provisionVariableAttributes.mock.calls[0][2].variableAttribute[0].value as string;

  it('creates the station and stores the password it connects with', async () => {
    const response = await post({ ocppConnectionName: 'STATION-1', password: A_VALID_PASSWORD });

    expect(response.json()).toEqual({
      success: true,
      payload: { ocppConnectionName: 'STATION-1', password: A_VALID_PASSWORD },
    });
    expect(createOrUpdateChargingStation).toHaveBeenCalledWith(DEFAULT_TENANT_ID, {
      tenantId: DEFAULT_TENANT_ID,
      ocppConnectionName: 'STATION-1',
    });
    const [, station, report] = provisionVariableAttributes.mock.calls[0];
    expect(station).toBe('STATION-1');
    expect(report.component.name).toBe('SecurityCtrlr');
    expect(report.variable.name).toBe('BasicAuthPassword');
    expect(storedPassword()).toBe(A_VALID_PASSWORD);
  });

  it('generates a strong password when none is given and returns it once', async () => {
    const response = await post({ ocppConnectionName: 'STATION-2' });

    const { password } = response.json().payload;
    expect(isValidPassword(password)).toBe(true);
    expect(storedPassword()).toBe(password);
  });

  it('refuses a weak password and stores nothing', async () => {
    const response = await post({ ocppConnectionName: 'STATION-3', password: 'short' });

    expect(response.json().success).toBe(false);
    expect(createOrUpdateChargingStation).not.toHaveBeenCalled();
    expect(provisionVariableAttributes).not.toHaveBeenCalled();
  });

  it('refuses an identity that cannot be part of the server address', async () => {
    const response = await post({ ocppConnectionName: 'bad id/with slash' });

    expect(response.statusCode).toBe(400);
    expect(createOrUpdateChargingStation).not.toHaveBeenCalled();
  });
});
