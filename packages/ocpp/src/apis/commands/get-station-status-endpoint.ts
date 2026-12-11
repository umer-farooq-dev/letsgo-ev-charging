// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import {
  AbstractEndpoint,
  DEFAULT_TENANT_ID,
  QuerySchema,
  type AbstractEndpointDependencies,
  type ICommandEndpointMetadata,
} from '@citrineos/base';
import { HttpMethod } from '@citrineos/types';
import type { IChargingStationRepository, IConnectorRepository } from '@citrineos/dal';
import type { FastifyRequest } from 'fastify';

const MAX_STATIONS = 200;

interface Querystring {
  tenantId: number;
  ocppConnectionNames: string;
}

interface Dependencies extends AbstractEndpointDependencies {
  chargingStationRepository: IChargingStationRepository;
  connectorRepository: IConnectorRepository;
}

type Route = { Querystring: Querystring };

export interface StationStatus {
  ocppConnectionName: string;
  known: boolean;
  isOnline: boolean;
  lastSeenAt: string | null;
  connectors: { connectorId: number | null; status: string | null; errorCode: string | null; since: string | null }[];
}

/**
 * Whether each charger is online and what each of its guns is doing, for a
 * comma-separated list of charger identities.
 */
export class GetStationStatusEndpoint extends AbstractEndpoint<Route> {
  static readonly route: ICommandEndpointMetadata = {
    method: HttpMethod.Get,
    path: '/stationStatus',
    description: 'Online state and connector status for a comma-separated list of chargers.',
    querySchema: QuerySchema('GetStationStatusQuerySchema', [
      { key: 'tenantId', type: 'number', required: true, defaultValue: String(DEFAULT_TENANT_ID) },
      { key: 'ocppConnectionNames', type: 'string', required: true },
    ]),
  };

  private readonly _chargingStationRepository: IChargingStationRepository;
  private readonly _connectorRepository: IConnectorRepository;

  constructor({ logger, chargingStationRepository, connectorRepository }: Dependencies) {
    super(logger);
    this._chargingStationRepository = chargingStationRepository;
    this._connectorRepository = connectorRepository;
  }

  async handle(request: FastifyRequest<Route>): Promise<StationStatus[]> {
    const tenantId = request.query.tenantId;
    const names = [
      ...new Set(
        request.query.ocppConnectionNames
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
      ),
    ].slice(0, MAX_STATIONS);

    return Promise.all(
      names.map(async (name): Promise<StationStatus> => {
        const station = await this._chargingStationRepository.readChargingStationByOcppConnectionName(
          tenantId,
          name,
        );
        if (!station) {
          return { ocppConnectionName: name, known: false, isOnline: false, lastSeenAt: null, connectors: [] };
        }
        const connectors = await this._connectorRepository.readConnectorsByStationId(tenantId, name);
        return {
          ocppConnectionName: name,
          known: true,
          isOnline: !!station.isOnline,
          lastSeenAt: station.latestOcppMessageTimestamp ?? null,
          connectors: connectors
            .map((c) => ({
              connectorId: c.connectorId ?? null,
              status: c.status ?? null,
              errorCode: c.errorCode ?? null,
              since: c.timestamp ?? null,
            }))
            .sort((a, b) => (a.connectorId ?? 0) - (b.connectorId ?? 0)),
        };
      }),
    );
  }
}
