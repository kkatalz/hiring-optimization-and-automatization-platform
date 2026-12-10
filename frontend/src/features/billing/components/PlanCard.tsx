import { useCreatePortalSessionMutation } from '@/features/billing/api/billingEndpoints';
import { getErrorMessage } from '@/shared/lib/errorMessage';
import type { BillingInfo } from '@/types';
import { Alert, Button, Card, CardContent, Typography } from '@mui/material';
import type { SerializedError } from '@reduxjs/toolkit';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { useEffect, useState } from 'react';

interface PlanCardProps {
  billing: BillingInfo | undefined;
  onUpgrade: () => void;
  isCreatingCheckoutSession: boolean;
  canManage: boolean;
  canUpgrade: boolean;
  activationPending: boolean;
}

const PlanCard = ({
  billing,
  onUpgrade,
  isCreatingCheckoutSession,
  canManage,
  canUpgrade,
  activationPending,
}: PlanCardProps) => {
  const [createPortalSession, { isLoading }] = useCreatePortalSessionMutation();

  const [portalError, setPortalError] = useState('');
  const [isRedirecting, setIsRedirecting] = useState(false);

  const handleManageBilling = async () => {
    setPortalError('');
    try {
      const result = await createPortalSession().unwrap();
      setIsRedirecting(true);
      window.location.href = result.url;
    } catch (err) {
      setPortalError(
        getErrorMessage(err as FetchBaseQueryError | SerializedError),
      );
    }
  };

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsRedirecting(false);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  return (
    <>
      {portalError && (
        <Alert severity='error'>
          Could not create portal session: {portalError}
        </Alert>
      )}

      <Card sx={{ p: 1, textAlign: 'left' }}>
        <CardContent>
          {billing?.plan === 'free' && (
            <Typography variant='h5' gutterBottom>
              Free plan, up to {billing?.vacancyLimit} vacancies
            </Typography>
          )}

          {billing?.plan === 'pro' && !billing?.cancelAtPeriodEnd && (
            <Typography variant='h5' gutterBottom>
              Pro until{' '}
              {billing?.currentPeriodEnd
                ? new Date(billing.currentPeriodEnd).toLocaleDateString()
                : '-'}
            </Typography>
          )}

          {billing?.plan === 'pro' && billing?.cancelAtPeriodEnd && (
            <Typography variant='h5' gutterBottom>
              Pro plan will end on{' '}
              {billing?.currentPeriodEnd
                ? new Date(billing.currentPeriodEnd).toLocaleDateString()
                : '-'}
            </Typography>
          )}

          {canManage &&
            canUpgrade &&
            billing?.plan === 'free' &&
            !activationPending && (
              <Button
                variant='contained'
                color='primary'
                onClick={onUpgrade}
                disabled={isCreatingCheckoutSession}
              >
                {isCreatingCheckoutSession ? 'Processing...' : 'Upgrade to Pro'}
              </Button>
            )}

          {canManage && !!billing?.status && (
            <Button
              onClick={() => handleManageBilling()}
              variant='outlined'
              color='primary'
              disabled={isLoading || isRedirecting}
            >
              Manage Billing
            </Button>
          )}
        </CardContent>
      </Card>
    </>
  );
};

export default PlanCard;
