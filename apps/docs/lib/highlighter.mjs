const el = (tagName, properties, children) => ({
  type: 'element',
  tagName,
  properties,
  children,
});
const txt = (value) => ({ type: 'text', value });

/** Code with no colours, in the shape the code blocks are styled by: pre > code > one .line each. */
function plain(code, { structure, meta }) {
  const inline = structure === 'inline';
  const lines = code.split('\n').flatMap((line, i) => {
    const part = inline
      ? txt(line)
      : el('span', { class: 'line' }, [txt(line)]);
    return i === 0 ? [part] : [inline ? el('br', {}, []) : txt('\n'), part];
  });
  return {
    type: 'root',
    children: inline
      ? lines
      : [
          el('pre', { class: 'shiki', tabindex: '0', ...meta }, [
            el('code', {}, lines),
          ]),
        ],
  };
}

/**
 * Code colours that can fail without taking the page with them. Each language is WebAssembly, loaded
 * in the reader's browser; where that is refused (a security header, an old browser), the code shows
 * without colours.
 * @param {import('fumadocs-core/highlight').Highlighter} inner
 * @returns {import('fumadocs-core/highlight').Highlighter}
 */
export function safeHighlighter(inner) {
  return {
    loadLanguage: async (...langs) => {
      try {
        await inner.loadLanguage?.(...langs);
      } catch (error) {
        console.warn('Code colours could not load.', error);
      }
    },
    codeToHast: (code, options) => {
      try {
        return inner.codeToHast(code, options);
      } catch {
        return plain(code, options);
      }
    },
  };
}
