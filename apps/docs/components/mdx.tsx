import defaultMdxComponents from 'fumadocs-ui/mdx';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import type { MDXComponents } from 'mdx/types';
import Link from 'next/link';

// What's new (public API step 13, board W2): the two fixed pieces scripts/whats-new.mjs may write.
// Their words live here, never in the generated page, so a note can't reach them.
function NotOpenYet() {
  return (
    <p className="whats-new-pre">
      The live API isn’t open yet. Test mode works now.
    </p>
  );
}

function NothingYet() {
  return (
    <div className="whats-new-none">
      <b>Nothing yet.</b>
      <p>
        Changes to the API, the button and the docs appear here once they’re
        live. Meanwhile, start with the{' '}
        <Link href="/quick-start">quick start</Link>.
      </p>
    </div>
  );
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    Step,
    Steps,
    NotOpenYet,
    NothingYet,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
