/**
 * Bounded LRU cache for lazily loaded Markdown note bodies on desktop vaults.
 * Keeps memory predictable on large vaults (thousands of notes) while making
 * recently opened notes switch instantaneously without re-reading disk.
 */
export interface CachedNoteBody {
  content: string;
  mtimeMs?: number;
  size?: number;
}

const DEFAULT_MAX_ENTRIES = 30;

export class NoteBodyCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CachedNoteBody>();

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = Math.max(4, Math.floor(maxEntries));
  }

  get(path: string, expectedMtimeMs?: number, expectedSize?: number): string | null {
    const entry = this.map.get(path);
    if (!entry) return null;
    if (
      expectedMtimeMs !== undefined &&
      entry.mtimeMs !== undefined &&
      entry.mtimeMs !== expectedMtimeMs
    ) {
      this.map.delete(path);
      return null;
    }
    if (expectedSize !== undefined && entry.size !== undefined && entry.size !== expectedSize) {
      this.map.delete(path);
      return null;
    }
    // Refresh recency (Map iteration order is insertion order)
    this.map.delete(path);
    this.map.set(path, entry);
    return entry.content;
  }

  set(path: string, content: string, mtimeMs?: number, size?: number): void {
    if (this.map.has(path)) {
      this.map.delete(path);
    }
    this.map.set(path, { content, mtimeMs, size });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  invalidate(path: string): void {
    this.map.delete(path);
  }

  rename(fromPath: string, toPath: string): void {
    const entry = this.map.get(fromPath);
    if (!entry) return;
    this.map.delete(fromPath);
    this.set(toPath, entry.content, entry.mtimeMs, entry.size);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

export const sharedNoteBodyCache = new NoteBodyCache(DEFAULT_MAX_ENTRIES);
