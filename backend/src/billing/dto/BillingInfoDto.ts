import { Plan } from '../../entities/plan';
import Stripe from 'stripe';

export class BillingInfoDto {
  plan: Plan;
  status: Stripe.Subscription.Status | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  vacancyLimit: number | null;
}
