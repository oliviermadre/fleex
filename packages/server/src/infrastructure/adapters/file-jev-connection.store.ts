import type { JevConnection, JevConnectionStore } from '../../application/ports/jev-connection.port.js';
import type { LoggerPort } from '../../application/ports/logger.port.js';
import type { ExecFn, HostFs } from '../host/types.js';

/**
 * Keeps the Jev key in `~/.fleex/connectors/jev.json` on the host, readable by its owner only: beside the Slack
 * connection, and out of the database.
 */
export class FileJevConnectionStore implements JevConnectionStore {
  private cached: JevConnection | null | undefined;

  constructor(
    private readonly hostFs: HostFs,
    private readonly execFn: ExecFn,
    private readonly homedir: string,
    private readonly logger: LoggerPort,
  ) {}

  private get dir() { return `${this.homedir}/.fleex/connectors`; }
  private get file() { return `${this.dir}/jev.json`; }

  /** What is known without reading the disk: null until `get` has run once. */
  peek(): JevConnection | null { return this.cached ?? null; }

  async get(): Promise<JevConnection | null> {
    if (this.cached !== undefined) return this.cached;
    try {
      if (!(await this.hostFs.exists(this.file))) return (this.cached = null);
      const parsed = JSON.parse(await this.hostFs.readFile(this.file)) as Partial<JevConnection>;
      this.cached = typeof parsed.key === 'string' && parsed.key
        ? { key: parsed.key, models: Array.isArray(parsed.models) ? parsed.models.map(String) : [], connectedAt: String(parsed.connectedAt ?? '') }
        : null;
    } catch (err) {
      /* the error's kind only: a JSON error quotes what it choked on, which here is the key */
      this.logger.warn('Jev connection file could not be read', { kind: err instanceof Error ? err.name : 'unknown' });
      this.cached = null;
    }
    return this.cached;
  }

  async save(connection: JevConnection): Promise<void> {
    /* the directory is locked before the file exists: it must never be reachable by another user, even briefly */
    await this.hostFs.mkdir(this.dir);
    await this.execFn('chmod', ['700', this.dir]);
    await this.hostFs.writeFile(this.file, JSON.stringify(connection, null, 2));
    await this.execFn('chmod', ['600', this.file]);
    this.cached = connection;
  }

  async clear(): Promise<void> {
    if (await this.hostFs.exists(this.file)) await this.hostFs.rm(this.file);
    this.cached = null;
  }
}
