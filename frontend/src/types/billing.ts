export type Plan = 'free' | 'pro';

export interface BillingInfo {
  plan: Plan;
  status: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  vacancyLimit: number | null;
}
