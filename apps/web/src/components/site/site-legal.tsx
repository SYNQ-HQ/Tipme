import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { SiteToc } from './site-toc';

type Props = { children?: ReactNode; id?: string };
const elements = (nodes: ReactNode) =>
  Children.toArray(nodes).filter(
    (node): node is ReactElement<Props> =>
      isValidElement(node) && typeof node.props === 'object',
  );

/** Every section's own heading, so the list can never name one that isn't there, or miss one. */
const headings = (sections: ReactNode) =>
  elements(sections).flatMap((section) =>
    elements(section.props.children)
      .filter((child) => child.type === 'h2' && child.props.id)
      .map((child) => ({
        id: child.props.id as string,
        label: Children.toArray(child.props.children)
          .filter((part) => typeof part === 'string')
          .join('')
          .trim(),
      })),
  );

/**
 * Privacy and Terms in the home page's look. The words are the pages' own: `children` are the same
 * sections today's column shows, untouched, with a list of them beside the text.
 */
export function SiteLegal({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="wrap" id="top">
      <header className="st-head">
        <p className="st-tag">Coming soon</p>
        <h1 className="st-h1">{title}</h1>
        <p className="lede st-lede">
          We are finalising our full {title.toLowerCase()} and will publish it
          here. Questions in the meantime? Start from{' '}
          <Link href="/#how">how TipMe works</Link>.
        </p>
      </header>
      <div className="st-doc">
        <SiteToc items={headings(children)} />
        <div className="st-prose">{children}</div>
      </div>
    </div>
  );
}
