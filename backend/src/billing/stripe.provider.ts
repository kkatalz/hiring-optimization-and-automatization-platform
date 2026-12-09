import Stripe from 'stripe';

export const STRIPE_CLIENT = 'STRIPE_CLIENT';

export const stripeProvider = {
  provide: STRIPE_CLIENT,
  useFactory: (): Stripe => new Stripe(process.env.STRIPE_SECRET_KEY!),
};
