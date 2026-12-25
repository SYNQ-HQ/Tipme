import { Card } from '@tipme/ui';

/**
 * In place of the tip form while the owner is still setting up payments: said before a
 * supporter chooses an amount, not after they press Tip ("Not sent yet").
 */
export function TipsNotReady({ recipient }: { recipient: string }) {
  return (
    <Card className="appreciation-card tips-not-ready">
      <h2>{recipient} can’t receive tips just yet.</h2>
      <p className="composer-description">
        They’re still setting up payments. Come back soon: this page will take
        tips as soon as they’re ready.
      </p>
    </Card>
  );
}

/**
 * In place of the tip form on a business's staff page while tips to this person there are paused
 * (the API's `notTakingTips`). Never says why.
 */
export function TipsPausedHere({
  recipient,
  place,
}: {
  recipient: string;
  place: string;
}) {
  return (
    <Card className="appreciation-card tips-not-ready">
      <h2>{recipient} isn’t taking tips here right now.</h2>
      <p className="composer-description">
        Someone else at {place} may be. Nothing has been sent.
      </p>
    </Card>
  );
}
