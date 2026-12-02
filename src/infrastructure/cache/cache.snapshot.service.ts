import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { CacheStore } from './cache.store';
import { CacheEntry, CacheKey } from './cache.types';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

@Injectable()
export class CacheSnapshotService implements OnModuleInit {
  private readonly ttlMs = Number(process.env.CACHE_TTL_MS ?? '60000');
  private readonly snapshotPath =
    process.env.CACHE_SNAPSHOT_PATH ?? './cache/snapshots.json';
  // Ligne de ta_cache_snapshots propre à l'environnement : staging et prod
  // peuvent partager la même base sans écraser le snapshot l'un de l'autre.
  private readonly snapshotKey = process.env.CACHE_SNAPSHOT_KEY ?? 'main';
  private readonly logger = new Logger(CacheSnapshotService.name);

  constructor(
    private readonly store: CacheStore,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit() {
    await this.loadSnapshotsOnBoot();
  }

  async loadSnapshotsOnBoot() {
    // Try MySQL first
    try {
      const row = await this.prisma.taCacheSnapshot.findUnique({
        where: { snapshotKey: this.snapshotKey },
      });
      if (row) {
        const raw = JSON.parse(row.data) as Record<string, CacheEntry<unknown>>;
        Object.keys(raw).forEach((key) =>
          this.store.setEntry(key as CacheKey, raw[key]),
        );
        this.logger.log('Cache snapshot loaded from DB.');
        return;
      }
    } catch (err) {
      this.logger.warn(`DB snapshot load failed, trying file: ${String(err)}`);
    }

    // Fallback: file
    if (!fs.existsSync(this.snapshotPath)) return;
    try {
      const raw = JSON.parse(
        fs.readFileSync(this.snapshotPath, 'utf8'),
      ) as Record<string, CacheEntry<unknown>>;
      Object.keys(raw).forEach((key) =>
        this.store.setEntry(key as CacheKey, raw[key]),
      );
      this.logger.log('Cache snapshot loaded from file.');
    } catch (err) {
      this.logger.warn(
        `Failed to load cache snapshot from file: ${String(err)}`,
      );
    }
  }

  getEntry<T>(key: CacheKey): CacheEntry<T> | null {
    return this.store.get<T>(key);
  }

  isStale(entry: CacheEntry<unknown> | null): boolean {
    if (!entry) return true;
    return Date.now() - entry.updatedAt > this.ttlMs;
  }

  async staleWhileRevalidate<T>(
    key: CacheKey,
    loader: () => Promise<T>,
  ): Promise<T> {
    const entry = this.store.get<T>(key);
    if (entry) {
      const isStale = Date.now() - entry.updatedAt > this.ttlMs;
      if (isStale) {
        loader()
          .then((fresh) => this.refresh(key, fresh))
          .catch((err) => this.logger.warn(err));
      }
      return entry.data;
    }
    const fresh = await loader();
    this.refresh(key, fresh);
    return fresh;
  }

  async readThrough<T>(key: CacheKey, loader: () => Promise<T>): Promise<T> {
    const entry = this.store.get<T>(key);
    if (!entry) {
      this.logger.debug(`${key} cache miss`);
      const fresh = await loader();
      this.refresh(key, fresh);
      return fresh;
    }

    const isStale = Date.now() - entry.updatedAt > this.ttlMs;
    if (!isStale) {
      this.logger.debug(`${key} cache hit fresh`);
      return entry.data;
    }

    this.logger.debug(`${key} cache stale refresh`);
    const fresh = await loader();
    this.refresh(key, fresh);
    return fresh;
  }

  setEntry<T>(key: CacheKey, data: T) {
    this.store.set(key, data);
    this.persist();
  }

  private refresh<T>(key: CacheKey, data: T) {
    this.store.set(key, data);
    this.persist();
  }

  /**
   * Oublie tout le cache : mémoire et ligne ta_cache_snapshots de cet
   * environnement (bascule de saison des TA_* : sans cela, le site public
   * continuerait à servir la saison purgée).
   */
  async invalider(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.store.clear();
    await this.prisma.taCacheSnapshot.deleteMany({
      where: { snapshotKey: this.snapshotKey },
    });
  }

  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  private persist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushPersist();
    }, 5000);
  }

  private flushPersist() {
    const obj: Record<string, CacheEntry<unknown>> = {};
    for (const [k, v] of this.store.entries()) obj[k] = v;
    const json = JSON.stringify(obj);

    this.prisma.taCacheSnapshot
      .upsert({
        where: { snapshotKey: this.snapshotKey },
        create: { snapshotKey: this.snapshotKey, data: json },
        update: { data: json },
      })
      .catch((err) =>
        this.logger.warn(`DB snapshot persist failed: ${String(err)}`),
      );

    try {
      fs.mkdirSync(path.dirname(this.snapshotPath), { recursive: true });
      fs.writeFileSync(this.snapshotPath, json);
    } catch {
      // Non-critical in container environments
    }
  }
}
