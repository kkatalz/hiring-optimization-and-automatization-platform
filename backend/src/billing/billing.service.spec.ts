import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm/dist/common/typeorm.utils';
import { TypeOrmModule } from '@nestjs/typeorm/dist/typeorm.module';
import { expect } from 'chai';
import * as sinon from 'sinon';
import Stripe from 'stripe';
import { Repository } from 'typeorm';
import {
  cleanDatabase,
  loadDatabase,
  testDatabaseConfig,
} from '../../test/database-setup';
import { testTenants } from '../../test/fixtures/testTenants';
import { nonExistentUUIDId } from '../../test/utils';
import { StripeWebhookEvent } from '../entities/stripeWebhookEvent';
import { Tenant } from '../entities/tenant';
import { BillingService } from './billing.service';
import { STRIPE_CLIENT } from './stripe.provider';
import { testUsers } from '../../test/fixtures/testUsers';
import { ConflictException } from '@nestjs/common';
import { setTimeout } from 'timers/promises';

describe('BillingService', () => {
  let billingService: BillingService;
  let tenantRepository: Repository<Tenant>;
  let eventRepository: Repository<StripeWebhookEvent>;

  let retrieveStub: sinon.SinonStub;
  let createCustomerStub: sinon.SinonStub;
  let listSubscriptionsStub: sinon.SinonStub;
  let cancelSubscriptionStub: sinon.SinonStub;
  let listSessionsStub: sinon.SinonStub;
  let expireSessionStub: sinon.SinonStub;
  let createSessionStub: sinon.SinonStub;

  beforeEach(async () => {
    retrieveStub = sinon.stub();
    createCustomerStub = sinon.stub();
    listSubscriptionsStub = sinon.stub();
    cancelSubscriptionStub = sinon.stub();
    listSessionsStub = sinon.stub();
    expireSessionStub = sinon.stub();
    createSessionStub = sinon.stub();

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(testDatabaseConfig),
        TypeOrmModule.forFeature([Tenant, StripeWebhookEvent]),
      ],
      providers: [
        BillingService,
        {
          provide: STRIPE_CLIENT,
          useValue: {
            subscriptions: {
              retrieve: retrieveStub,
              list: listSubscriptionsStub,
              cancel: cancelSubscriptionStub,
            },
            customers: { create: createCustomerStub },
            checkout: {
              sessions: {
                list: listSessionsStub,
                expire: expireSessionStub,
                create: createSessionStub,
              },
            },
          },
        },
      ],
    }).compile();

    billingService = module.get(BillingService);
    tenantRepository = module.get(getRepositoryToken(Tenant));
    eventRepository = module.get(getRepositoryToken(StripeWebhookEvent));

    await loadDatabase({ Tenant: testTenants });
  });

  afterEach(async () => {
    sinon.restore();
    await cleanDatabase();
  });

  it('should be defined', () => {
    expect(billingService).to.exist;
  });

  describe('planFromStatus', () => {
    it('should return the correct plan for each subscription status', () => {
      const testCases = [
        { status: 'active', expectedPlan: 'pro' },
        { status: 'trialing', expectedPlan: 'pro' },
        { status: 'past_due', expectedPlan: 'pro' },
        { status: 'canceled', expectedPlan: 'free' },
        { status: 'unpaid', expectedPlan: 'free' },
        { status: 'incomplete', expectedPlan: 'free' },
        { status: 'incomplete_expired', expectedPlan: 'free' },
        { status: 'paused', expectedPlan: 'free' },
        { status: null, expectedPlan: 'free' },
      ];

      testCases.forEach(({ status, expectedPlan }) => {
        const plan = billingService['planFromStatus'](status);
        expect(plan).to.equal(expectedPlan);
      });
    });
  });

  describe('createCheckoutSession', () => {
    const userAdmin = testUsers[0];

    const fakeSubscription: Stripe.Subscription = {
      id: 'sub_1N0Z5Y2eZvKYlo2C0g6k8J3L',
      status: 'active',
      cancel_at_period_end: false,
      metadata: { tenantId: userAdmin.tenantId },
      items: {
        data: [{ current_period_end: 1700000000 }],
      },
    } as unknown as Stripe.Subscription;

    const fakeSession1: Stripe.Checkout.Session = {
      id: nonExistentUUIDId,
      status: 'open',
      customer: nonExistentUUIDId,
    } as unknown as Stripe.Checkout.Session;

    const fakeSession2 = {
      ...fakeSession1,
      id: '0bebbaff-77e3-402d-8c41-6438720d40fa',
    };

    it('should throw 409 and sync sub with tenant when tenant does not have a subscription in the DB but has an active one in Stripe', async () => {
      await tenantRepository.update(testTenants[0].id, {
        stripeCustomerId: 'cus_123',
        stripeSubscriptionId: null,
        subscriptionStatus: null,
      });

      listSubscriptionsStub.returns([fakeSubscription]);

      let caughtError;
      try {
        await billingService.createCheckoutSession(userAdmin);
      } catch (error) {
        caughtError = error;
      }

      expect(caughtError).to.be.instanceOf(ConflictException);
      expect(caughtError?.message).to.equal(
        'This company already has a Pro subscription. Use "Manage billing" to change it.',
      );

      expect(createSessionStub.notCalled).to.equal(true);

      // Sub was synced into tenant
      const syncedTenant = await tenantRepository.findOneByOrFail({
        id: userAdmin.tenantId,
      });
      expect(syncedTenant.stripeSubscriptionId).to.equal(fakeSubscription.id);
      expect(syncedTenant.subscriptionStatus).to.equal(fakeSubscription.status);
      expect(syncedTenant.cancelAtPeriodEnd).to.equal(
        fakeSubscription.cancel_at_period_end,
      );
      expect(syncedTenant.currentPeriodEnd?.getTime()).to.equal(
        fakeSubscription.items.data[0].current_period_end * 1000,
      );
    });

    it('should close open sessions before creating a new one', async () => {
      await tenantRepository.update(testTenants[0].id, {
        stripeCustomerId: 'cus_123',
      });

      listSubscriptionsStub.returns([]);
      listSessionsStub.returns([fakeSession1, fakeSession2]);
      createSessionStub.resolves({ client_secret: 'cs_test_secret' });

      await billingService.createCheckoutSession(testUsers[0]);

      expect(expireSessionStub.callCount === 2).to.equal(true);
      expect(expireSessionStub.calledBefore(createSessionStub)).to.equal(true);

      expect(createSessionStub.calledOnce).to.equal(true);
    });

    it('should handle two parallel requests one after the other, so the second one sees what the first one did', async () => {
      const userAdmin = testUsers[0];
      const userRecruiter = testUsers[1];

      createCustomerStub.callsFake(async () => {
        await setTimeout(50);
        return { id: 'cus_123' };
      });

      listSubscriptionsStub.returns([]);
      listSessionsStub.returns([]);
      createSessionStub.resolves({ client_secret: 'cs_test_secret' });

      await Promise.all([
        billingService.createCheckoutSession(userAdmin),
        billingService.createCheckoutSession(userRecruiter),
      ]);

      expect(createCustomerStub.calledOnce).to.equal(true);
      expect(createSessionStub.calledTwice).to.equal(true);
    });
  });

  describe('handleEvent', () => {
    const tenant = testTenants[0];

    const fakeSubscription: Stripe.Subscription = {
      id: 'sub_1N0Z5Y2eZvKYlo2C0g6k8J3L',
      status: 'active',
      cancel_at_period_end: false,
      metadata: { tenantId: tenant.id },
      items: {
        data: [{ current_period_end: 1700000000 }],
      },
    } as unknown as Stripe.Subscription;

    const makeIncomingEvent = (
      id: string,
      type: string,
      subscriptionId: string,
    ) =>
      ({
        id,
        type,
        data: { object: { id: subscriptionId } },
      }) as Stripe.Event;

    it(`should sync subscription with tenant's billing info on customer.subscription.updated`, async () => {
      retrieveStub.resolves(fakeSubscription);
      const event = makeIncomingEvent(
        'evt',
        'customer.subscription.updated',
        fakeSubscription.id,
      );

      await billingService.handleEvent(event);

      expect(retrieveStub.calledOnceWithExactly(fakeSubscription.id)).to.equal(
        true,
      );

      const updatedTenant = await tenantRepository.findOneByOrFail({
        id: tenant.id,
      });
      expect(updatedTenant.stripeSubscriptionId).to.equal(fakeSubscription.id);
      expect(updatedTenant.subscriptionStatus).to.equal(
        fakeSubscription.status,
      );
      expect(updatedTenant.cancelAtPeriodEnd).to.equal(
        fakeSubscription.cancel_at_period_end,
      );
      expect(updatedTenant.currentPeriodEnd?.getTime()).to.equal(
        fakeSubscription.items.data[0].current_period_end * 1000,
      );

      expect(await eventRepository.countBy({ id: event.id })).to.equal(1);
    });

    it('should retrieve subscription only once for the same event calling twice', async () => {
      retrieveStub.resolves(fakeSubscription);
      const event = makeIncomingEvent(
        'evt',
        'customer.subscription.updated',
        fakeSubscription.id,
      );

      await billingService.handleEvent(event);
      await billingService.handleEvent(event);

      expect(retrieveStub.calledOnceWithExactly(fakeSubscription.id)).to.equal(
        true,
      );

      expect(await eventRepository.countBy({ id: event.id })).to.equal(1);
    });

    it('should not save event if retrieve rejects', async () => {
      retrieveStub.rejects(new Error('Stripe is down'));
      const event = makeIncomingEvent(
        'evt',
        'customer.subscription.updated',
        fakeSubscription.id,
      );

      let caughtError: Error | undefined;
      try {
        await billingService.handleEvent(event);
      } catch (error) {
        caughtError = error;
      }

      expect(caughtError?.message).to.equal('Stripe is down');

      const nonUpdatedTenant = await tenantRepository.findOneByOrFail({
        id: tenant.id,
      });

      expect(nonUpdatedTenant.subscriptionStatus).to.be.null;
      expect(await eventRepository.countBy({ id: event.id })).to.equal(0);
    });

    it('should not throw if subscription has unknown tenant, but should log instead', async () => {
      retrieveStub.resolves({
        ...fakeSubscription,
        metadata: { tenantId: nonExistentUUIDId },
      });

      const event = makeIncomingEvent(
        'evt',
        'customer.subscription.updated',
        fakeSubscription.id,
      );

      const warnStub = sinon.stub(billingService['logger'], 'warn');

      await billingService.handleEvent(event);

      expect(
        warnStub.calledOnceWithExactly(
          `Subscription ${fakeSubscription.id} has no known tenant; ignored.`,
        ),
      ).to.equal(true);
      expect(await eventRepository.countBy({ id: event.id })).to.equal(1);

      // Every tenant still has subscriptionStatus null
      const tenants = await tenantRepository.find();
      tenants.forEach((t) => {
        expect(t.subscriptionStatus).to.be.null;
      });
    });

    it('should ignore and return for unknown event types', async () => {
      const event = makeIncomingEvent(
        'evt',
        'unknown.event.type',
        fakeSubscription.id,
      );

      await billingService.handleEvent(event);

      expect(retrieveStub.notCalled).to.equal(true);

      // The event id is still recorded, so a redelivery is skipped too.
      expect(await eventRepository.countBy({ id: event.id })).to.equal(1);
    });

    it('should cancel duplicated Pro subscription for the tenant and log a warning', async () => {
      const stripeSubscriptionId = 'sub_123';

      await tenantRepository.update(testTenants[0].id, {
        stripeSubscriptionId,
        subscriptionStatus: 'active',
      });

      const event = makeIncomingEvent(
        'evt',
        'customer.subscription.created',
        fakeSubscription.id,
      );

      retrieveStub.resolves({
        ...fakeSubscription,
        metadata: { tenantId: testTenants[0].id },
      });

      cancelSubscriptionStub.resolves(fakeSubscription.id);

      const warnStub = sinon.stub(billingService['logger'], 'warn');

      await billingService.handleEvent(event);

      expect(
        cancelSubscriptionStub.calledOnceWithExactly(fakeSubscription.id),
      ).to.equal(true);

      expect(
        warnStub.calledOnceWithExactly(
          `Incoming subscription duplicates the existing one ${stripeSubscriptionId} for tenant ${testTenants[0].id}. Cancelled subscription ${fakeSubscription.id}.`,
        ),
      ).to.equal(true);

      expect(await eventRepository.countBy({ id: event.id })).to.equal(1);

      const existingTenant = await tenantRepository.findOne({
        where: { id: testTenants[0].id },
      });
      expect(existingTenant?.stripeSubscriptionId).to.equal(
        stripeSubscriptionId,
      );
    });
  });
});
