import { Module } from '@nestjs/common';
import { Tenant } from '../entities/tenant';
import { StripeWebhookEvent } from '../entities/stripeWebhookEvent';
import { stripeProvider } from './stripe.provider';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Tenant, StripeWebhookEvent]),
    RedisModule,
  ],
  controllers: [BillingController],
  providers: [BillingService, stripeProvider],
  exports: [BillingService],
})
export class BillingModule {}
