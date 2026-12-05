/** The Jev (TypeSafe) API key Fleex asks Jev with, and when it was saved. */
export interface JevConnection {
  /** Secret: never returned by the API, never logged. */
  readonly key: string;
  /** The model names the key could ask when it was checked. */
  readonly models: string[];
  readonly connectedAt: string;
}

/** Where the Jev key lives: with the connectors, out of the app config and out of any layout. */
export interface JevConnectionStore {
  get(): Promise<JevConnection | null>;
  save(connection: JevConnection): Promise<void>;
  clear(): Promise<void>;
}
