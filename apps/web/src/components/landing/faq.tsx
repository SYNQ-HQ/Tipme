import { FAQ } from '@/lib/landing/copy';

/** Eight questions as native <details> (keyboard and screen-reader friendly, no script). */
export function Faq() {
  return (
    <div className="wrap">
      <section
        className="sec pat"
        id="faq"
        data-scene="base"
        aria-labelledby="faqH"
      >
        <div className="faqgrid">
          <div className="faqhead rl">
            <h2 className="h2" id="faqH">
              Questions, answered.
            </h2>
            <p className="small">
              Still stuck? Our team can help from your dashboard.
            </p>
          </div>
          <div className="faq">
            {FAQ.map((f, i) => (
              <details key={f.q} open={i === 0}>
                <summary>{f.q}</summary>
                <div className="a">
                  {f.a}
                  {f.items && (
                    <ul>
                      {f.items.map((it) => (
                        <li key={it}>{it}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
