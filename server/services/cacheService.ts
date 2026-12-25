import Redis from 'ioredis';
import type { CacheStats } from '../../shared/types.ts';
import { logger } from '../logger.ts';

interface MemoryCacheEntry {
  value: Buffer | string;
  isBuffer: boolean;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 1500;

class HybridCacheService {
  private redis: Redis | null = null;
  private redisConnected = false;
  private memoryStore = new Map<string, MemoryCacheEntry>();
  private stats = {
    hits: 0,
    misses: 0,
    tileHits: 0,
    searchHits: 0,
  };

  constructor() {
    const redisUrl = process.env['REDIS_URL']?.trim();
    if (redisUrl) {
      this.initRedis(redisUrl);
    }
  }

  private initRedis(redisUrl: string): void {
    try {
      const client = new Redis(redisUrl, {
        lazyConnect: true,
        connectTimeout: 2500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });

      client.on('ready', () => {
        this.redisConnected = true;
        logger.info('Redis cache terhubung dan aktif.');
      });

      client.on('error', (err) => {
        if (this.redisConnected) {
          logger.warn('Koneksi Redis terputus, beralih sementara ke cache memori LRU.', {
            error: err.message,
          });
        }
        this.redisConnected = false;
      });

      client.on('close', () => {
        this.redisConnected = false;
      });

      this.redis = client;
      void client.connect().catch((err: Error) => {
        logger.warn('Redis tidak tersedia saat startup, menggunakan fallback cache memori LRU.', {
          error: err.message,
        });
        this.redisConnected = false;
      });
    } catch (err) {
      logger.warn('Gagal menginisialisasi Redis client, menggunakan fallback cache memori LRU.', {
        error: err instanceof Error ? err.message : String(err),
      });
      this.redis = null;
      this.redisConnected = false;
    }
  }

  public isRedisActive(): boolean {
    return Boolean(this.redis && this.redisConnected);
  }

  private pruneMemory(): void {
    const now = Date.now();
    for (const [k, entry] of this.memoryStore.entries()) {
      if (entry.expiresAt <= now) {
        this.memoryStore.delete(k);
      }
    }
    while (this.memoryStore.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memoryStore.keys().next().value;
      if (!oldestKey) break;
      this.memoryStore.delete(oldestKey);
    }
  }

  private recordHit(key: string): void {
    this.stats.hits += 1;
    if (key.startsWith('tile:')) this.stats.tileHits += 1;
    if (key.startsWith('search:')) this.stats.searchHits += 1;
  }

  public async getBuffer(key: string): Promise<Buffer | null> {
    if (this.isRedisActive() && this.redis) {
      try {
        const buf = await this.redis.getBuffer(key);
        if (buf) {
          this.recordHit(key);
          return buf;
        }
        this.stats.misses += 1;
        return null;
      } catch {
        this.redisConnected = false;
      }
    }

    const entry = this.memoryStore.get(key);
    if (!entry) {
      this.stats.misses += 1;
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.memoryStore.delete(key);
      this.stats.misses += 1;
      return null;
    }
    // LRU touch
    this.memoryStore.delete(key);
    this.memoryStore.set(key, entry);
    this.recordHit(key);
    return entry.isBuffer ? (entry.value as Buffer) : Buffer.from(String(entry.value));
  }

  public async setBuffer(key: string, value: Buffer, ttlSeconds = 300): Promise<void> {
    if (this.isRedisActive() && this.redis) {
      try {
        await this.redis.set(key, value, 'EX', ttlSeconds);
        return;
      } catch {
        this.redisConnected = false;
      }
    }

    this.pruneMemory();
    this.memoryStore.set(key, {
      value,
      isBuffer: true,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  public async getJson<T>(key: string): Promise<T | null> {
    if (this.isRedisActive() && this.redis) {
      try {
        const raw = await this.redis.get(key);
        if (raw) {
          this.recordHit(key);
          return JSON.parse(raw) as T;
        }
        this.stats.misses += 1;
        return null;
      } catch {
        this.redisConnected = false;
      }
    }

    const entry = this.memoryStore.get(key);
    if (!entry) {
      this.stats.misses += 1;
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.memoryStore.delete(key);
      this.stats.misses += 1;
      return null;
    }
    this.memoryStore.delete(key);
    this.memoryStore.set(key, entry);
    this.recordHit(key);
    return JSON.parse(entry.isBuffer ? (entry.value as Buffer).toString('utf8') : (entry.value as string)) as T;
  }

  public async setJson(key: string, data: unknown, ttlSeconds = 120): Promise<void> {
    const serialized = JSON.stringify(data);
    if (this.isRedisActive() && this.redis) {
      try {
        await this.redis.set(key, serialized, 'EX', ttlSeconds);
        return;
      } catch {
        this.redisConnected = false;
      }
    }

    this.pruneMemory();
    this.memoryStore.set(key, {
      value: serialized,
      isBuffer: false,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  public async invalidatePrefix(prefix: string): Promise<number> {
    let removed = 0;
    for (const k of Array.from(this.memoryStore.keys())) {
      if (k.startsWith(prefix)) {
        this.memoryStore.delete(k);
        removed += 1;
      }
    }

    if (this.isRedisActive() && this.redis) {
      try {
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redis.del(...keys);
            removed += keys.length;
          }
        } while (cursor !== '0');
      } catch {
        this.redisConnected = false;
      }
    }
    return removed;
  }

  public async flushAll(): Promise<void> {
    this.memoryStore.clear();
    if (this.isRedisActive() && this.redis) {
      try {
        await this.redis.flushdb();
      } catch {
        this.redisConnected = false;
      }
    }
  }

  public async getStats(): Promise<CacheStats> {
    let keysCount = this.memoryStore.size;
    if (this.isRedisActive() && this.redis) {
      try {
        keysCount = await this.redis.dbsize();
      } catch {
        this.redisConnected = false;
      }
    }
    const total = this.stats.hits + this.stats.misses;
    return {
      backend: this.isRedisActive() ? 'redis' : 'memory_lru',
      hits: this.stats.hits,
      misses: this.stats.misses,
      keysCount,
      hitRatePercent: total > 0 ? Math.round((this.stats.hits / total) * 1000) / 10 : 0,
      tileHits: this.stats.tileHits,
      searchHits: this.stats.searchHits,
    };
  }

  public async close(): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        // ignore on shutdown
      }
      this.redisConnected = false;
    }
  }
}

const globalCache = globalThis as typeof globalThis & {
  __nusantaraCacheService?: HybridCacheService;
};

export const cacheService = (globalCache.__nusantaraCacheService ??= new HybridCacheService());
