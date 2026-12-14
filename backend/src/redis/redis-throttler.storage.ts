import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from './redis.service';

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redisService: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    _blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `throttle:${throttlerName}:${key}`;

    const script = `
      local hits = redis.call('INCR', KEYS[1])
      if hits == 1 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
      end
      local pttl = redis.call('PTTL', KEYS[1])
      return { hits, pttl }
    `;

    const [totalHits, remainingMs] = (await this.redisService.client.eval(
      script,
      1,
      redisKey,
      ttl,
    )) as [number, number];

    const secondsToExpire = Math.ceil(Math.max(remainingMs, 0) / 1000); // ms to s
    const isBlocked = totalHits > limit;

    return {
      totalHits,
      timeToExpire: secondsToExpire,
      isBlocked,
      timeToBlockExpire: isBlocked ? secondsToExpire : 0,
    };
  }
}
