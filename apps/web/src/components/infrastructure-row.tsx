import { DOCS_URL } from '@/lib/docs-url';
import { WHO } from '@/lib/who-choices';
import { MenuIcon } from './menu-icon';
import { WhoWords } from './who-words';

const ROW = WHO[3];

/**
 * The header's "Infrastructure" choice: a link to the developer guides while the developer API is
 * open, "Coming soon" while it isn't. `open` left out is not known yet: the words alone, so no pill
 * flashes and goes.
 */
export function InfrastructureRow({ open }: { open?: boolean }) {
  const inside = (
    <>
      <MenuIcon path={ROW.icon} className="who__icon" />
      <div className="who__words">
        <WhoWords
          title={ROW.title}
          text={ROW.text}
          comingSoon={open === false}
        />
      </div>
    </>
  );
  return open ? (
    <a className="who__item" data-who-item href={DOCS_URL}>
      {inside}
    </a>
  ) : (
    <div className="who__item" data-who-item>
      {inside}
    </div>
  );
}
