import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';

    this.client = new Redis(url, {
      maxRetriesPerRequest: 2,
      lazyConnect: false,
    });

    this.client.on('error', (err) =>
      this.logger.warn(`Redis error: ${err.message}`),
    );
  }

  async getValue<T>(key: string): Promise<T | null> {
    try {
      const storedValue = await this.client.get(key);

      return storedValue ? (JSON.parse(storedValue) as T) : null;
    } catch (err) {
      this.logger.warn(
        `Cache GET failed for ${key}: ${(err as Error).message}`,
      );

      return null; // Fail open: returns null so the caller queries PostgreSQL instead of throwing 500
    }
  }

  async setValue(
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      this.logger.warn(
        `Cache SET failed for ${key}: ${(err as Error).message}`,
      );
    }
  }

  async deleteKeys(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;

    try {
      await this.client.del(...keys);
    } catch (err) {
      this.logger.warn(`Cache DEL failed: ${(err as Error).message}`);
    }
  }

  async setLock(lockKey: string, ttlMs: number): Promise<string | null> {
    const uniqueLockToken = randomUUID();

    const result = await this.client.set(
      lockKey,
      uniqueLockToken,
      'PX',
      ttlMs,
      'NX',
    );

    return result === 'OK' ? uniqueLockToken : null;
  }

  //* Safely unlocks a resource by checking that you still own the lock before deleting it */
  async deleteLock(lockKey: string, uniqueLockToken: string): Promise<void> {
    const script = `
      if redis.call('GET', KEYS[1]) == ARGV[1] then
        return redis.call('DEL', KEYS[1])
      end
      return 0
    `;

    await this.client.eval(script, 1, lockKey, uniqueLockToken); // 1 tells Redis how many of the following arguments are database key names
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
