import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Stripe from 'stripe';
import { DataSource, EntityManager } from 'typeorm';
import { Repository } from 'typeorm/repository/Repository.js';
import { Tenant } from '../entities/tenant';
import { Vacancy } from '../entities/vacancy';
import { STRIPE_CLIENT } from './stripe.provider';
import { UserDto } from '../user/dto/user.dto';
import { FREE_VACANCY_LIMIT, Plan, PRO_STATUSES } from '../entities/plan';
import { BillingInfoDto } from './dto/BillingInfoDto';
import { StripeWebhookEvent } from '../entities/stripeWebhookEvent';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  async getBillingInfo(user: UserDto): Promise<BillingInfoDto> {
    const tenant = await this.getTenantOrThrow(user.tenantId);
    const plan = this.planFromStatus(tenant.subscriptionStatus);

    return {
      plan,
      status: tenant.subscriptionStatus,
      currentPeriodEnd: tenant.currentPeriodEnd,
      cancelAtPeriodEnd: tenant.cancelAtPeriodEnd,
      vacancyLimit: plan === Plan.pro ? null : FREE_VACANCY_LIMIT,
    };
  }

  async createCheckoutSession(
    user: UserDto,
  ): Promise<{ clientSecret: string }> {
    const lockKey = `lock:billing:checkout:${user.tenantId}`;
    const uniqueLockToken = await this.redisService.setLock(lockKey, 15_000);

    if (!uniqueLockToken) {
      throw new ConflictException(
        'A checkout session is already being created for this company. Please wait a moment.',
      );
    }

    try {
      const tenant = await this.getTenantOrThrow(user.tenantId);
      const customerId = await this.getOrCreateCustomer(tenant);

      const subscriptions = this.stripe.subscriptions.list({
        customer: customerId,
      });

      for await (const sub of subscriptions) {
        if (PRO_STATUSES.includes(sub.status)) {
          await this.applySubscriptionToTenant(tenant, sub);

          throw new ConflictException(
            'This company already has a Pro subscription. Use "Manage billing" to change it.',
          );
        }
      }

      // Close open sessions before creating a new one
      const openSessions = this.stripe.checkout.sessions.list({
        customer: customerId,
        status: 'open',
      });

      for await (const openSession of openSessions)
        await this.stripe.checkout.sessions.expire(openSession.id);

      const session = await this.stripe.checkout.sessions.create({
        ui_mode: 'embedded_page',
        mode: 'subscription',
        customer: customerId,
        line_items: [{ price: process.env.STRIPE_PRO_PRICE_ID!, quantity: 1 }],
        client_reference_id: tenant.id,
        subscription_data: { metadata: { tenantId: tenant.id } },
        return_url: `${process.env.FRONTEND_URL}/billing?checkout=success`,
      });

      if (!session.client_secret) {
        throw new InternalServerErrorException(
          'Stripe returned no client secret.',
        );
      }

      return {
        clientSecret: session.client_secret,
      };
    } finally {
      await this.redisService.deleteLock(lockKey, uniqueLockToken);
    }
  }

  async createPortalSession(user: UserDto): Promise<{ url: string }> {
    const tenant = await this.getTenantOrThrow(user.tenantId);

    if (!tenant.stripeCustomerId)
      throw new BadRequestException('No billing account yet. Upgrade first.');

    const portal = await this.stripe.billingPortal.sessions.create({
      customer: tenant.stripeCustomerId,
      return_url: `${process.env.FRONTEND_URL}/billing`,
    });

    return { url: portal.url };
  }

  async handleEvent(event: Stripe.Event): Promise<void> {
    const lockKey = `lock:billing:webhook:${event.id}`;
    const uniqueLockToken = await this.redisService.setLock(lockKey, 30_000);

    if (!uniqueLockToken) return;

    try {
      await this.dataSource.transaction(async (manager) => {
        const webhookEventHappened = await manager.findOneBy(
          StripeWebhookEvent,
          {
            id: event.id,
          },
        );

        if (webhookEventHappened) return;

        await this.applyEvent(event, manager);
        await manager.insert(StripeWebhookEvent, {
          id: event.id,
          type: event.type,
        });
      });
    } finally {
      await this.redisService.deleteLock(lockKey, uniqueLockToken);
    }
  }

  async canCreateVacancy(
    tenantId: string,
    manager: EntityManager,
  ): Promise<void> {
    if (!tenantId)
      throw new ForbiddenException('This user does not belong to a company.');

    const tenant = await manager.findOne(Tenant, {
      where: { id: tenantId },
      lock: { mode: 'pessimistic_write' }, // a second upcoming request waits here
    });

    if (!tenant) throw new NotFoundException('Company not found.');

    if (this.planFromStatus(tenant.subscriptionStatus) === Plan.pro) return;

    const vacancyCount = await manager.count(Vacancy, { where: { tenantId } });

    if (vacancyCount >= FREE_VACANCY_LIMIT)
      throw new ForbiddenException(
        `Free plan limit reached. Upgrade to Pro to create more than ${FREE_VACANCY_LIMIT} vacancies.`,
      );
  }

  private async applyEvent(
    event: Stripe.Event,
    manager: EntityManager,
  ): Promise<void> {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;

        if (session.mode !== 'subscription' || !session.subscription) return;

        const subscriptionId =
          typeof session.subscription === 'string'
            ? session.subscription
            : session.subscription.id;

        await this.syncSubscription(subscriptionId, manager);
        return;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await this.syncSubscription(event.data.object.id, manager);
        return;

      default:
        return;
    }
  }

  /** Loads the subscription and its tenant, then applies it */
  private async syncSubscription(
    subscriptionId: string,
    manager: EntityManager,
  ): Promise<void> {
    const subscription =
      await this.stripe.subscriptions.retrieve(subscriptionId);

    const tenantId = subscription.metadata.tenantId;
    const tenant = tenantId
      ? await manager.findOne(Tenant, {
          where: { id: tenantId },
          lock: { mode: 'pessimistic_write' },
        })
      : null;

    if (!tenant) {
      this.logger.warn(
        `Subscription ${subscription.id} has no known tenant; ignored.`,
      );
      return;
    }

    await this.applySubscriptionToTenant(tenant, subscription, manager);
  }

  /** Writes the subscription onto the tenant. Cancels it if the tenant already has a different Pro subscription */
  private async applySubscriptionToTenant(
    tenant: Tenant,
    subscription: Stripe.Subscription,
    manager: EntityManager = this.tenantRepository.manager,
  ): Promise<void> {
    const isDuplicate =
      !!tenant.stripeSubscriptionId &&
      tenant.stripeSubscriptionId !== subscription.id &&
      this.planFromStatus(tenant.subscriptionStatus) === Plan.pro;

    if (isDuplicate) {
      if (
        subscription.status !== 'canceled' &&
        subscription.status !== 'incomplete_expired'
      ) {
        await this.stripe.subscriptions.cancel(subscription.id);

        this.logger.warn(
          `Incoming subscription duplicates the existing one ${tenant.stripeSubscriptionId} for tenant ${tenant.id}. Cancelled subscription ${subscription.id}.`,
        );
      }

      return;
    }

    tenant.stripeSubscriptionId = subscription.id;
    tenant.subscriptionStatus = subscription.status;
    tenant.cancelAtPeriodEnd = subscription.cancel_at_period_end;

    const periodEnd = subscription.items.data[0]?.current_period_end; // Unix seconds
    tenant.currentPeriodEnd = periodEnd ? new Date(periodEnd * 1000) : null;

    await manager.save(tenant);
  }

  private planFromStatus(
    status: Stripe.Subscription.Status | undefined | null,
  ): Plan {
    if (!status) return Plan.free;

    return PRO_STATUSES.includes(status) ? Plan.pro : Plan.free;
  }

  private async getTenantOrThrow(
    tenantId: string | undefined,
  ): Promise<Tenant> {
    if (!tenantId)
      throw new ForbiddenException('This user does not belong to a company.');

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) throw new NotFoundException('Company not found.');

    return tenant;
  }

  private async getOrCreateCustomer(tenant: Tenant): Promise<string> {
    if (tenant.stripeCustomerId) return tenant.stripeCustomerId; // reuse: one customer per tenant

    const customer = await this.stripe.customers.create(
      { email: tenant.email, metadata: { tenantId: tenant.id } },
      { idempotencyKey: `customer-for-tenant-${tenant.id}` }, // a retried request can't make a 2nd customer
    );

    tenant.stripeCustomerId = customer.id;
    await this.tenantRepository.save(tenant);

    return customer.id;
  }
}
