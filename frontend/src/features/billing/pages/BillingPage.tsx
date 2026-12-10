import { useAppSelector } from '@/app/hooks';
import { isStripeConfigured } from '@/app/config';
import {
  useCreateCheckoutSessionMutation,
  useGetBillingQuery,
} from '@/features/billing/api/billingEndpoints';
import PlanCard from '@/features/billing/components/PlanCard';
import UpgradePlanCheckout, {
  PAYMENTS_NOT_CONFIGURED,
} from '@/features/billing/components/UpgradePlanCheckout';
import { isAdmin } from '@/shared/auth/roles';
import { getErrorMessage } from '@/shared/lib/errorMessage';
import { Alert, CircularProgress, Typography } from '@mui/material';
import type { SerializedError } from '@reduxjs/toolkit';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

const BillingPage = () => {
  const role = useAppSelector((state) => state.auth.user?.role);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const justPaid = searchParams.get('checkout') === 'success';
  const [activationTimedOut, setActivationTimedOut] = useState(false); // means: we gave up waiting for the webhook

  const { data, isLoading, error } = useGetBillingQuery(undefined, {
    // polling is used to check if the webhook has been received and the subscription status has been updated
    pollingInterval: justPaid && !activationTimedOut ? 2000 : 0,
  });

  const isPro = data?.plan === 'pro';
  const waitingForWebhook = justPaid && !isPro && !activationTimedOut;
  const activationPending = justPaid && !isPro && activationTimedOut;

  useEffect(() => {
    if (!justPaid || !isPro) return;

    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('checkout');
        return next;
      },
      { replace: true },
    );
  }, [justPaid, isPro, setSearchParams]);

  useEffect(() => {
    if (!waitingForWebhook) return;

    const timeoutId = setTimeout(() => {
      setActivationTimedOut(true);
    }, 30_000);

    return () => clearTimeout(timeoutId);
  }, [waitingForWebhook]);

  const [createCheckoutSession, { isLoading: isCreatingCheckoutSession }] =
    useCreateCheckoutSessionMutation();
  const [clientSecret, setClientSecret] = useState<string | null>(null);

  const handleUpgrade = async () => {
    setCheckoutError(null);
    try {
      const result = await createCheckoutSession().unwrap();
      setClientSecret(result.clientSecret);
    } catch (err) {
      const errorMessage = getErrorMessage(
        err as FetchBaseQueryError | SerializedError,
      );
      setCheckoutError(errorMessage);
    }
  };

  if (waitingForWebhook && !error) {
    return (
      <>
        <Typography>Activating your plan...</Typography>
        <CircularProgress aria-label='Activating your plan' />
      </>
    );
  }

  if (isLoading) return <CircularProgress aria-label='Loading billing info' />;

  return (
    <>
      {error && (
        <Alert severity='error'>
          Could not load billing info:{' '}
          {getErrorMessage(error as FetchBaseQueryError | SerializedError)}
        </Alert>
      )}

      {checkoutError && <Alert severity='error'>{checkoutError}</Alert>}

      {!isStripeConfigured && isAdmin(role) && (
        <Alert severity='warning'>{PAYMENTS_NOT_CONFIGURED}</Alert>
      )}

      {activationPending && (
        <Alert severity='info'>
          Payment received. Your plan will be activated shortly, refresh the
          page in a minute.
        </Alert>
      )}

      {clientSecret ? (
        <UpgradePlanCheckout
          clientSecret={clientSecret}
          onBack={() => setClientSecret(null)}
        />
      ) : (
        <PlanCard
          billing={data}
          onUpgrade={handleUpgrade}
          isCreatingCheckoutSession={isCreatingCheckoutSession}
          canManage={isAdmin(role)}
          canUpgrade={isStripeConfigured}
          activationPending={activationPending}
        />
      )}
    </>
  );
};

export default BillingPage;
