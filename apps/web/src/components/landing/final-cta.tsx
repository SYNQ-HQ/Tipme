import { FinalFx } from './final-fx';
import { FinalLink } from './final-link';

/**
 * The closing block: "Get your link." over the smoke shader, with five coins to grab and throw.
 * The markup is server-rendered; FinalFx (shader and coins) and FinalLink (the handle-aware
 * button) are the client islands. The heading, button and line sit above the coins.
 */
export function FinalCta() {
  return (
    <div className="wrap">
      <section
        className="final"
        id="final"
        data-scene="purple"
        aria-labelledby="finH"
      >
        <FinalFx />
        <h2 className="h2 rs" id="finH">
          Get your link.
        </h2>
        <FinalLink />
        <div className="small">Grab a coin and throw it.</div>
      </section>
    </div>
  );
}
