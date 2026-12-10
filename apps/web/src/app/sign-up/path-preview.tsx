import type { ForkChoice } from './fork';

/**
 * Sign-up's picture of the two paths (10 Dec 2026): a personal tip page and a business page,
 * side by side. Picking one brings it forward. A picture only: the names, the address and the
 * amounts are placeholders that say so ("Your name", "@you"), and nothing here is a control.
 */
export function PathPreview({ picked }: { picked: ForkChoice | null }) {
  return (
    <div
      className="path-preview"
      data-picked={picked ?? undefined}
      aria-hidden="true"
    >
      <div className="path-card path-card--tipped">
        <div className="path-card__cover" />
        <div className="path-card__body">
          <span className="path-card__avatar">Y</span>
          <strong>Your name</strong>
          <span className="path-card__chip">usetipme.xyz/@you</span>
          <div className="path-card__amounts">
            <span className="money">₦2,000</span>
            <span className="money" data-on="true">
              ₦5,000
            </span>
            <span className="money">₦10,000</span>
          </div>
          <span className="path-card__tip">Tip</span>
        </div>
      </div>

      <div className="path-card path-card--business">
        <div className="path-card__head">
          <span className="path-card__logo">B</span>
          <div>
            <strong>Your business</strong>
            <span>Your location</span>
          </div>
        </div>
        <span className="path-card__ask">Who served you?</span>
        <div className="path-card__people">
          {[0, 1, 2].map((i) => (
            <span key={i}>
              <i />
            </span>
          ))}
        </div>
        <span className="path-card__code">One code per place</span>
      </div>
    </div>
  );
}
