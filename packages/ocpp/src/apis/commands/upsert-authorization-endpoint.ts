// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import {
  AbstractEndpoint,
  type AbstractEndpointDependencies,
  type ICommandEndpointMetadata,
  type IMessageConfirmation,
} from '@citrineos/base';
import { HttpMethod, type AuthorizationCreate } from '@citrineos/types';
import type {
  IAuthorizationRepository,
  UpdateChargingStationPasswordQueryString,
} from '@citrineos/dal';
import { UpdateChargingStationPasswordQuerySchema } from '@citrineos/dal';
import type { FastifyRequest } from 'fastify';

/** RFID card UIDs, and the Central tokens LetsGo issues for app users. */
const ID_TOKEN_TYPES = ['ISO14443', 'ISO15693', 'Central'] as const;
const STATUSES = ['Accepted', 'Blocked'] as const;

interface UpsertAuthorizationBody {
  idToken: string;
  idTokenType: (typeof ID_TOKEN_TYPES)[number];
  status: (typeof STATUSES)[number];
}

interface Dependencies extends AbstractEndpointDependencies {
  authorizationRepository: IAuthorizationRepository;
}

type Route = {
  Body: UpsertAuthorizationBody;
  Querystring: UpdateChargingStationPasswordQueryString;
};

/**
 * Creates or updates who may charge: an RFID card or a LetsGo app user.
 *
 * A charge only starts for an idTag known here with status Accepted. Blocking a
 * card is the same call with status Blocked.
 *
 * One card may run several charges at once: station staff start every gun
 * with the same few cards. Refusing that (ConcurrentTx) makes the charger
 * resend the start every few seconds, and the stop messages queued behind it
 * never arrive. Who pays, and how much may be spent, is decided by LetsGo.
 */
export class UpsertAuthorizationEndpoint extends AbstractEndpoint<Route> {
  static readonly route: ICommandEndpointMetadata = {
    method: HttpMethod.Put,
    path: '/authorization',
    description:
      'Creates an RFID card or app user token, or changes its status. Accepted may charge, Blocked may not.',
    querySchema: UpdateChargingStationPasswordQuerySchema,
    bodySchema: {
      type: 'object',
      required: ['idToken', 'idTokenType', 'status'],
      additionalProperties: false,
      properties: {
        // OCPP 1.6 idTag: at most 20 characters.
        idToken: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,20}$' },
        idTokenType: { type: 'string', enum: [...ID_TOKEN_TYPES] },
        status: { type: 'string', enum: [...STATUSES] },
      },
    },
  };

  private readonly _authorizationRepository: IAuthorizationRepository;

  constructor({ logger, authorizationRepository }: Dependencies) {
    super(logger);
    this._authorizationRepository = authorizationRepository;
  }

  async handle(request: FastifyRequest<Route>): Promise<IMessageConfirmation> {
    const { idToken, idTokenType, status } = request.body;
    const tenantId = request.query.tenantId;

    const existing = await this._authorizationRepository.readAllByQuerystring(tenantId, {
      idToken,
    });
    if (existing.length > 1) {
      return { success: false, payload: `More than one authorization for ${idToken}` };
    }

    const saved = existing[0]
      ? await this._authorizationRepository.updateByKey(
          tenantId,
          { idTokenType, status, concurrentTransaction: true },
          String(existing[0].id),
        )
      : await this._authorizationRepository.createAuthorization(tenantId, {
          tenantId,
          idToken,
          idTokenType,
          status,
          concurrentTransaction: true,
        } as AuthorizationCreate);

    this._logger.info(`Authorization ${idToken} is now ${status}`);
    return { success: true, payload: { id: saved?.id, idToken, idTokenType, status } };
  }
}
