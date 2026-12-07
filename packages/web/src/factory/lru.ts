/** A map that keeps at most `size` entries, letting go of the least recently used one (`drop` is told, to free it). */
export class Lru<K, V> {
  private readonly m = new Map<K, V>();
  constructor(private readonly size: number, private readonly drop: (v: V) => void = () => {}) {}
  get(k: K): V | undefined {
    const v = this.m.get(k);
    if (v !== undefined) { this.m.delete(k); this.m.set(k, v); }
    return v;
  }
  set(k: K, v: V): void {
    this.m.delete(k); this.m.set(k, v);
    while (this.m.size > this.size) { const [old, ov] = this.m.entries().next().value as [K, V]; this.m.delete(old); this.drop(ov); }
  }
}
