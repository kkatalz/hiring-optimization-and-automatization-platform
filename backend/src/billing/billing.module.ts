import { Module } from '@nestjs/common';
import { Tenant } from '../entities/tenant';
import { Vacancy } from '../entities/vacancy';
import { StripeWebhookEvent } from '../entities/stripeWebhookEvent';
import { stripeProvider } from './stripe.provider';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant, Vacancy, StripeWebhookEvent])],
  controllers: [BillingController],
  providers: [BillingService, stripeProvider],
  exports: [BillingService],
})
export class BillingModule {}
