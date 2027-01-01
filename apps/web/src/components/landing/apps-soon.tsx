/** Pictures of the real apps with made-up people and amounts, cut short: the card hides the rest. */
const SCREENS = [
  {
    src: '/brand/app-iphone.webp',
    height: 952,
    alt: 'TipMe’s home screen on an iPhone: the balance, a new tip and recent tips, with example names and amounts.',
  },
  {
    src: '/brand/app-android.webp',
    height: 952,
    alt: 'The same screen in TipMe on an Android phone, with example names and amounts.',
  },
] as const;

/**
 * The phone apps are coming (owner, 1 Jan 2027, review board batch 52). No date, store badge or
 * button until there is an app to get, and it repeats what the hero promises: tipping needs none.
 */
export function AppsSoon() {
  return (
    <div className="wrap">
      <section
        className="appsoon rv"
        id="apps"
        data-scene="base"
        aria-labelledby="appsH"
      >
        <div className="words">
          <span className="soontag">Coming soon</span>
          <h2 id="appsH">Your tips, in your pocket.</h2>
          <p>
            TipMe for iPhone and Android. Your supporters still need no app.
          </p>
          <p className="eg">Example screens</p>
        </div>
        <div className="phones">
          {SCREENS.map((s) => (
            <div key={s.src}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={s.src}
                alt={s.alt}
                width={600}
                height={s.height}
                loading="lazy"
                decoding="async"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
