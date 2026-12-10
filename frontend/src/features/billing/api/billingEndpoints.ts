import type { BillingInfo } from '@/types';
import { baseApi } from '../../../app/api/baseApi';

export const billingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBilling: builder.query<BillingInfo, void>({
      query: () => `billing/me`,
      providesTags: ['Billing'],
    }),

    createCheckoutSession: builder.mutation<{ clientSecret: string }, void>({
      query: () => ({
        url: 'billing/checkout-session',
        method: 'POST',
      }),
      invalidatesTags: (_result, error) => (error ? ['Billing'] : []),
    }),

    createPortalSession: builder.mutation<{ url: string }, void>({
      query: () => ({
        url: 'billing/portal-session',
        method: 'POST',
      }),
    }),
  }),
});

export const {
  useGetBillingQuery,
  useCreateCheckoutSessionMutation,
  useCreatePortalSessionMutation,
} = billingApi;
