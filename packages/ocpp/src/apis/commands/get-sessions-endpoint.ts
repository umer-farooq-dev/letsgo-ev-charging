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
import type { ITransactionRepository } from '@citrineos/dal';
import type { FastifyRequest } from 'fastify';

const MAX_LIMIT = 500;

interface Querystring {
  tenantId: number;
  since: string;
  limit?: number;
}

interface Dependencies extends AbstractEndpointDependencies {
  transactionRepository: ITransactionRepository;
}

type Route = { Querystring: Querystring };

export interface SessionSummary {
  transactionId: string;
  ocppConnectionName: string | null;
  connectorId: number | null;
  idToken: string | null;
  isActive: boolean;
  startTime: string | null;
  endTime: string | null;
  meterStartWh: number | null;
  totalKwh: number | null;
  stoppedReason: string | null;
}

/**
 * Charging sessions for an outside system to keep its own copy current: every
 * running one, and every one that started or ended since `since`.
 */
export class GetSessionsEndpoint extends AbstractEndpoint<Route> {
  static readonly route: ICommandEndpointMetadata = {
    method: HttpMethod.Get,
    path: '/sessions',
    description: 'Running sessions, and sessions that started or ended since the given time.',
    querySchema: QuerySchema('GetSessionsQuerySchema', [
      { key: 'tenantId', type: 'number', required: true, defaultValue: String(DEFAULT_TENANT_ID) },
      { key: 'since', type: 'string', required: true },
      { key: 'limit', type: 'number' },
    ]),
  };

  private readonly _transactionRepository: ITransactionRepository;

  constructor({ logger, transactionRepository }: Dependencies) {
    super(logger);
    this._transactionRepository = transactionRepository;
  }

  async handle(request: FastifyRequest<Route>): Promise<SessionSummary[]> {
    const since = new Date(request.query.since);
    if (Number.isNaN(since.getTime())) {
      throw Object.assign(new Error('since must be an ISO date'), { statusCode: 400 });
    }
    const limit = Math.min(Math.max(Number(request.query.limit) || MAX_LIMIT, 1), MAX_LIMIT);

    const rows = await this._transactionRepository.readTransactionsForSync(
      request.query.tenantId,
      since,
      limit,
    );

    return rows.map((t) => ({
      transactionId: t.transactionId,
      ocppConnectionName: t.station?.ocppConnectionName ?? null,
      connectorId: t.connector?.connectorId ?? null,
      idToken: t.authorization?.idToken ?? null,
      isActive: t.isActive,
      startTime: toIso(t.startTime),
      endTime: toIso(t.endTime),
      meterStartWh: t.meterStart == null ? null : Number(t.meterStart),
      totalKwh: t.totalKwh == null ? null : Number(t.totalKwh),
      stoppedReason: t.stoppedReason ?? null,
    }));
  }
}

function toIso(value: unknown): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
