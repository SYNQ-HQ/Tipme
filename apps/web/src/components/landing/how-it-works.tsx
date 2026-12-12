import { HowTabs } from './how-tabs';

/**
 * "Tipped in three steps." Server HTML around the tabs: the section, its heading and the tab
 * panels' frame. Base scene. The heading (the `rl` reveal) is passed into the client tabs so it
 * sits beside them.
 */
export function HowItWorks() {
  return (
    <div className="wrap">
      <section
        className="sec"
        id="how"
        data-scene="base"
        aria-labelledby="howH"
      >
        <HowTabs
          heading={
            <h2 className="h2 rl" id="howH">
              Tipped in three steps.
            </h2>
          }
        />
      </section>
    </div>
  );
}
