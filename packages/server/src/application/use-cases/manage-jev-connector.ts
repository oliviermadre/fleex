import type { JevConnectorStatus } from '@fleex/shared';
import type { JevConnection, JevConnectionStore } from '../ports/jev-connection.port.js';
import type { LoggerPort } from '../ports/logger.port.js';
import { ConnectorError } from '../../domain/errors.js';
import { JevApiError } from '../../factory/jev.port.js';

/**
 * Connect, inspect and disconnect the Jev connector. The key is checked against the API before it is stored (listing
 * the models costs nothing), and is never handed back out.
 */
export class ManageJevConnectorUseCase {
  constructor(
    private readonly connections: JevConnectionStore,
    private readonly api: { models(key: string): Promise<string[]> },
    private readonly logger: LoggerPort,
  ) {}

  async status(): Promise<JevConnectorStatus> {
    return toStatus(await this.connections.get());
  }

  async connect(rawKey: unknown): Promise<JevConnectorStatus> {
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (key.length < 8 || /\s/.test(key)) throw new ConnectorError('That does not look like a Jev API key.', 'CONNECTOR_INVALID_TOKEN');
    let models: string[];
    try {
      models = await this.api.models(key);
    } catch (err) {
      const status = err instanceof JevApiError ? err.status : 0;
      this.logger.warn('Jev key check failed', { status });
      if (status === 401 || status === 403) throw new ConnectorError('Jev refused this key.', 'CONNECTOR_INVALID_TOKEN');
      throw new ConnectorError('Jev could not be reached to check the key. Try again in a moment.', 'CONNECTOR_UPSTREAM_FAILED');
    }
    const connection: JevConnection = { key, models, connectedAt: new Date().toISOString() };
    await this.connections.save(connection);
    this.logger.info('Jev connector saved', { models: models.length });
    return toStatus(connection);
  }

  async disconnect(): Promise<JevConnectorStatus> {
    await this.connections.clear();
    this.logger.info('Jev connector removed');
    return { connected: false };
  }
}

function toStatus(connection: JevConnection | null): JevConnectorStatus {
  if (!connection) return { connected: false };
  return { connected: true, keyHint: `…${connection.key.slice(-4)}`, models: connection.models, connectedAt: connection.connectedAt };
}
