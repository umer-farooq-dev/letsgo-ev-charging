// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TENANT_ID } from '@citrineos/base';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpsertAuthorizationEndpoint } from '@/apis/commands/upsert-authorization-endpoint.js';
import { createTestContainer, getTestInstance } from '@test/test-container.js';
import { mountEndpoint, type MountedEndpoint } from '@test/providers/endpoint-harness.js';

const URL = '/commands/authorization';

describe('UpsertAuthorizationEndpoint', () => {
  const { container } = createTestContainer();

  let readAllByQuerystring: ReturnType<typeof vi.fn>;
  let createAuthorization: ReturnType<typeof vi.fn>;
  let updateByKey: ReturnType<typeof vi.fn>;
  let mounted: MountedEndpoint;

  beforeEach(async () => {
    vi.clearAllMocks();
    readAllByQuerystring = vi.fn().mockResolvedValue([]);
    createAuthorization = vi.fn().mockResolvedValue({ id: 7 });
    updateByKey = vi.fn().mockResolvedValue({ id: 7 });
    const endpoint = getTestInstance(container, UpsertAuthorizationEndpoint, {
      authorizationRepository: { readAllByQuerystring, createAuthorization, updateByKey },
    });
    mounted = await mountEndpoint(endpoint, UpsertAuthorizationEndpoint.route);
  });

  const put = (body: Record<string, unknown>) =>
    mounted.server.inject({
      method: 'PUT',
      url: `${URL}?tenantId=${DEFAULT_TENANT_ID}`,
      payload: body,
    });

  it('creates a card that may charge', async () => {
    const response = await put({
      idToken: 'A1B2C3D4',
      idTokenType: 'ISO14443',
      status: 'Accepted',
    });

    expect(response.json().success).toBe(true);
    expect(createAuthorization).toHaveBeenCalledWith(DEFAULT_TENANT_ID, {
      tenantId: DEFAULT_TENANT_ID,
      idToken: 'A1B2C3D4',
      idTokenType: 'ISO14443',
      status: 'Accepted',
      concurrentTransaction: true,
    });
    expect(updateByKey).not.toHaveBeenCalled();
  });

  it('blocks an existing card instead of creating a second one', async () => {
    readAllByQuerystring.mockResolvedValue([{ id: 7, idToken: 'A1B2C3D4' }]);

    const response = await put({ idToken: 'A1B2C3D4', idTokenType: 'ISO14443', status: 'Blocked' });

    expect(response.json().success).toBe(true);
    expect(updateByKey).toHaveBeenCalledWith(
      DEFAULT_TENANT_ID,
      { idTokenType: 'ISO14443', status: 'Blocked', concurrentTransaction: true },
      '7',
    );
    expect(createAuthorization).not.toHaveBeenCalled();
  });

  it('refuses a status other than Accepted or Blocked', async () => {
    const response = await put({ idToken: 'A1B2C3D4', idTokenType: 'ISO14443', status: 'Expired' });

    expect(response.statusCode).toBe(400);
    expect(createAuthorization).not.toHaveBeenCalled();
  });

  it('refuses an idTag longer than OCPP 1.6 allows', async () => {
    const response = await put({
      idToken: 'X'.repeat(21),
      idTokenType: 'Central',
      status: 'Accepted',
    });

    expect(response.statusCode).toBe(400);
  });
});
