import { isStripeConfigured, stripePublishableKey } from '@/app/config';
import { Alert, Button } from '@mui/material';
import { loadStripe } from '@stripe/stripe-js';
import {
  EmbeddedCheckout,
  EmbeddedCheckoutProvider,
} from '@stripe/react-stripe-js';
import { useMemo } from 'react';

// null when the key is missing: loadStripe('') would fail and leave an empty form
const stripePromise = isStripeConfigured
  ? loadStripe(stripePublishableKey)
  : null;

export const PAYMENTS_NOT_CONFIGURED =
  'Payments are not configured: the Stripe publishable key is missing.';

interface UpgradePlanCheckoutProps {
  clientSecret: string;
  onBack: () => void;
}

const UpgradePlanCheckout = ({
  clientSecret,
  onBack,
}: UpgradePlanCheckoutProps) => {
  const options = useMemo(
    () => ({ fetchClientSecret: () => Promise.resolve(clientSecret) }),
    [clientSecret],
  );

  return (
    <>
      <Button sx={{ fontWeight: 'bold' }} onClick={onBack}>
        Back
      </Button>
      {stripePromise ? (
        <EmbeddedCheckoutProvider stripe={stripePromise} options={options}>
          <EmbeddedCheckout />
        </EmbeddedCheckoutProvider>
      ) : (
        <Alert severity='warning'>{PAYMENTS_NOT_CONFIGURED}</Alert>
      )}
    </>
  );
};

export default UpgradePlanCheckout;
