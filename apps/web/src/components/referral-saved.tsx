'use client';
import { useState } from 'react';
import { Button } from '@tipme/ui';
import {
  getDeviceSignals,
  referralApi,
  useReferralConfig,
} from '@/lib/referral-client';
import { forgetReferral } from '@/lib/referral-flow';
import { longDateOf } from '@/lib/lagos-time';

/**
 * On the Privacy page, only in a browser that holds a referral link's cookie: until when, and a way
 * to remove it now, with this device's code (approved on the review board, 27 Dec 2026).
 */
export function ReferralSaved() {
  const config = useReferralConfig();
  const [step, setStep] = useState<'kept' | 'removing' | 'removed' | 'failed'>(
    'kept',
  );
  if (!config?.savedUntil) return null;
  const remove = async () => {
    setStep('removing');
    const done = await forgetReferral({
      api: referralApi,
      config,
      collect: getDeviceSignals,
    });
    setStep(done ? 'removed' : 'failed');
  };
  return (
    <div style={{ marginBottom: 24 }}>
      <p role="status">
        {step === 'removed' ? (
          <strong>
            Removed. Nothing from a TipMe link is saved in this browser.
          </strong>
        ) : step === 'failed' ? (
          <strong>
            That didn’t go through. Check your connection, then try again.
          </strong>
        ) : (
          <strong>
            This browser has a cookie from a TipMe link. It goes by itself on{' '}
            {longDateOf(config.savedUntil)}.
          </strong>
        )}
      </p>
      {step !== 'removed' && (
        <Button
          variant="secondary"
          disabled={step === 'removing'}
          onClick={() => void remove()}
        >
          {step === 'removing' ? 'Removing' : 'Remove it now'}
        </Button>
      )}
    </div>
  );
}
