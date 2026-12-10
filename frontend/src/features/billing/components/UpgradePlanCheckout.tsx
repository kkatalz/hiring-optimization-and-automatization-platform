import { stripePublishableKey } from '@/app/config';
import { Button } from '@mui/material';
import { loadStripe } from '@stripe/stripe-js';
import {
  EmbeddedCheckout,
  EmbeddedCheckoutProvider,
} from '@stripe/react-stripe-js';
import { useMemo } from 'react';

const stripePromise = loadStripe(stripePublishableKey);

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
      <EmbeddedCheckoutProvider stripe={stripePromise} options={options}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </>
  );
};

export default UpgradePlanCheckout;
