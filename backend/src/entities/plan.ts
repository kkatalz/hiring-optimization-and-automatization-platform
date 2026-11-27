import Stripe from 'stripe';

export enum Plan {
  free = 'free',
  pro = 'pro',
}

export const FREE_VACANCY_LIMIT = 3;
export const PRO_STATUSES: readonly Stripe.Subscription.Status[] = [
  'active',
  'trialing',
  'past_due',
];
