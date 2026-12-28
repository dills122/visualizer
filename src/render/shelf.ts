/** Keeps the few most recently used of many costly things, and builds the rest again when they are wanted. */
export class Shelf<T> {
  private readonly kept = new Map<string, T>(); // least recently used first

  constructor(private readonly limit: number, private readonly make: (name: string) => T, private readonly dispose: (value: T) => void) {}

  /** `inUse` stays whatever the limit says. */
  get(name: string, inUse: readonly T[] = []): T {
    let value = this.kept.get(name);
    if (value === undefined) {
      for (const [other, old] of this.kept) {
        if (this.kept.size < this.limit) break;
        if (inUse.includes(old)) continue;
        this.kept.delete(other);
        this.dispose(old);
      }
      value = this.make(name);
    }
    this.kept.delete(name);
    this.kept.set(name, value);
    return value;
  }

  has(name: string): boolean {
    return this.kept.has(name);
  }

  values(): IterableIterator<T> {
    return this.kept.values();
  }
}
