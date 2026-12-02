import Link from 'next/link';
import type { Block, Inline } from '@/lib/careers/markdown';

/**
 * The careers Markdown (lib/careers/markdown.ts) as React elements. Text is always a React string,
 * so React escapes it: a `<script>` in a role file is shown as the words it is. Links are only
 * those safeHref allowed; a site path uses next/link.
 */
export function MarkdownInline({ nodes }: { nodes: Inline[] }) {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        return node.text;
      case 'br':
        return <br key={i} />;
      case 'strong':
        return (
          <strong key={i}>
            <MarkdownInline nodes={node.children} />
          </strong>
        );
      case 'em':
        return (
          <em key={i}>
            <MarkdownInline nodes={node.children} />
          </em>
        );
      case 'link':
        return node.href.startsWith('/') ? (
          <Link key={i} href={node.href}>
            <MarkdownInline nodes={node.children} />
          </Link>
        ) : (
          <a key={i} href={node.href}>
            <MarkdownInline nodes={node.children} />
          </a>
        );
    }
  });
}

function MarkdownBlock({ block }: { block: Block }) {
  switch (block.type) {
    case 'heading': {
      const Heading = block.level === 2 ? 'h2' : 'h3';
      return (
        <Heading>
          <MarkdownInline nodes={block.text} />
        </Heading>
      );
    }
    case 'paragraph':
      return (
        <p>
          <MarkdownInline nodes={block.text} />
        </p>
      );
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List>
          {block.items.map((item, i) => (
            <li key={i}>
              <MarkdownInline nodes={item} />
            </li>
          ))}
        </List>
      );
    }
    case 'table':
      return (
        <table className="role-table">
          <thead>
            <tr>
              {block.head.map((cell, i) => (
                <th key={i} scope="col">
                  <MarkdownInline nodes={cell} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {/* Always as many cells as the header (a short row is padded). */}
                {block.head.map((_, i) =>
                  i === 0 ? (
                    <th key={i} scope="row">
                      <MarkdownInline nodes={row.cells[0] ?? []} />
                    </th>
                  ) : (
                    <td key={i}>
                      <MarkdownInline nodes={row.cells[i] ?? []} />
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

export function Markdown({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, i) => <MarkdownBlock key={i} block={block} />);
}
