// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import {
  type AuthenticationOptions,
  type ICache,
  CacheNamespace,
  createIdentifier,
  notNull,
} from '@citrineos/base';
import { IncomingMessage } from 'http';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { AuthenticatorFilter } from './authenticator-filter.js';

/**
 * Notes a second connection for a charging station that is already connected.
 *
 * It no longer refuses it. A charger that loses its link (mobile data, WiFi
 * hotspot) often reconnects before this server notices the old socket is dead,
 * then retries every few seconds and stays offline until the old one times out.
 * The new connection, once it has passed every other check, replaces the old
 * one in WebsocketNetworkConnection._onConnection; a slot held by another
 * instance is still refused there.
 */
export class ConnectedStationFilter extends AuthenticatorFilter {
  private _cache: ICache;

  constructor({ cache, logger }: { cache: ICache; logger: Logger<ILogObj> }) {
    super(logger);
    this._cache = cache;
  }

  protected shouldFilter(_options: AuthenticationOptions) {
    return true;
  }

  protected async filter(
    tenantId: number,
    ocppConnectionName: string,
    _request: IncomingMessage,
  ): Promise<void> {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const isAlreadyConnected = notNull(
      await this._cache.get(identifier, CacheNamespace.Connections),
    );
    if (isAlreadyConnected) {
      this._logger.warn(
        `New connection for already connected identifier ${identifier}; it will replace the old one`,
      );
    }
  }
}

export default ConnectedStationFilter;
