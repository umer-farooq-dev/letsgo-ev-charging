// SPDX-FileCopyrightText: 2026 LetsGo
//
// SPDX-License-Identifier: Apache-2.0
import {
  AbstractEndpoint,
  type AbstractEndpointDependencies,
  type ICommandEndpointMetadata,
  type IMessageConfirmation,
} from '@citrineos/base';
import {
  AttributeEnum,
  DataEnum,
  HttpMethod,
  MutabilityEnum,
  type ChargingStationDto,
  type OCPP2_common_types,
} from '@citrineos/types';
import type {
  IChargingStationRepository,
  UpdateChargingStationPasswordQueryString,
} from '@citrineos/dal';
import { UpdateChargingStationPasswordQuerySchema } from '@citrineos/dal';
import type { DeviceModelService } from '@services/device-model/device-model-service.js';
import { generatePassword, isValidPassword } from '@services/index.js';
import type { FastifyRequest } from 'fastify';

interface RegisterChargingStationBody {
  ocppConnectionName: string;
  password?: string;
}

interface Dependencies extends AbstractEndpointDependencies {
  deviceModelService: DeviceModelService;
  chargingStationRepository: IChargingStationRepository;
}

type Route = {
  Body: RegisterChargingStationBody;
  Querystring: UpdateChargingStationPasswordQueryString;
};

/**
 * Registers a charger before it first connects, with the password it will use.
 *
 * Unknown chargers are refused and every connection is checked against a stored
 * password, so a charger has to be registered here first. The response carries
 * the password once, so the caller can enter it on the charger. Registering an
 * existing charger again replaces its password.
 */
export class RegisterChargingStationEndpoint extends AbstractEndpoint<Route> {
  static readonly route: ICommandEndpointMetadata = {
    method: HttpMethod.Post,
    path: '/registerChargingStation',
    description:
      'Registers a charger and stores the password it connects with. Without a password one is generated and returned.',
    querySchema: UpdateChargingStationPasswordQuerySchema,
    bodySchema: {
      type: 'object',
      required: ['ocppConnectionName'],
      additionalProperties: false,
      properties: {
        // The identity the charger puts at the end of its server address.
        ocppConnectionName: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,48}$' },
        password: { type: 'string' },
      },
    },
  };

  private readonly _deviceModelService: DeviceModelService;
  private readonly _chargingStationRepository: IChargingStationRepository;

  constructor({ logger, deviceModelService, chargingStationRepository }: Dependencies) {
    super(logger);
    this._deviceModelService = deviceModelService;
    this._chargingStationRepository = chargingStationRepository;
  }

  async handle(request: FastifyRequest<Route>): Promise<IMessageConfirmation> {
    const { ocppConnectionName } = request.body;
    const tenantId = request.query.tenantId;

    if (request.body.password !== undefined && !isValidPassword(request.body.password)) {
      return {
        success: false,
        payload: 'Invalid password: 16 to 40 characters from letters, digits and *-_=:+|@.',
      };
    }
    const password = request.body.password ?? generatePassword();

    await this._chargingStationRepository.createOrUpdateChargingStation(tenantId, {
      tenantId,
      ocppConnectionName,
    } as ChargingStationDto);

    await this._deviceModelService.provisionVariableAttributes(
      tenantId,
      ocppConnectionName,
      {
        component: { name: 'SecurityCtrlr' },
        variable: { name: 'BasicAuthPassword' },
        variableAttribute: [
          { type: AttributeEnum.Actual, value: password, mutability: MutabilityEnum.WriteOnly },
        ],
        variableCharacteristics: { dataType: DataEnum.passwordString, supportsMonitoring: false },
      } as OCPP2_common_types.ReportDataType,
      true,
    );

    this._logger.info(`Registered charging station ${ocppConnectionName} in tenant ${tenantId}`);
    return { success: true, payload: { ocppConnectionName, password } };
  }
}
