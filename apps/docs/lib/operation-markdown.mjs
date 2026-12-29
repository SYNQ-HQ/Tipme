// An API reference page as plain Markdown: the page people see is drawn by a component, so its
// Markdown copy (/reference/<name>.md) is written from the same OpenAPI document instead.

const block = (value) =>
  `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;

/** `value` with every `$ref` into the document replaced by what it points at. */
function resolved(value, doc) {
  if (Array.isArray(value)) return value.map((item) => resolved(item, doc));
  if (typeof value !== 'object' || value === null) return value;
  if (typeof value.$ref === 'string')
    return resolved(
      value.$ref
        .slice(2)
        .split('/')
        .reduce((at, key) => at[key], doc),
      doc,
    );
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, resolved(item, doc)]),
  );
}

export function operationMarkdown(doc, method, path) {
  const operation = resolved(doc.paths[path][method], doc);
  const parts = [
    `# ${operation.summary}`,
    `\`${method.toUpperCase()} ${doc.servers[0].url}${path}\``,
  ];
  if (operation.description) parts.push(operation.description);

  const schemaOf = (content) => content?.['application/json']?.schema;
  const body = schemaOf(operation.requestBody?.content);
  const parameters = (operation.parameters ?? []).map((p) => {
    const facts = [p.in, p.required ? 'required' : 'optional', p.schema?.type];
    const says = p.description ? `: ${p.description}` : '';
    return `- \`${p.name}\` (${facts.filter(Boolean).join(', ')})${says}`;
  });
  if (parameters.length || body) parts.push('## Send');
  if (parameters.length) parts.push(parameters.join('\n'));
  if (body) parts.push('The JSON body, as a JSON Schema:', block(body));

  parts.push('## Answers');
  for (const [status, answer] of Object.entries(operation.responses)) {
    parts.push(`### ${status === 'default' ? 'Any error' : status}`);
    if (answer.description) parts.push(answer.description);
    // A refusal: one whole example says it better than the schema every refusal shares.
    const [example] = Object.values(
      answer.content?.['application/json']?.examples ?? {},
    );
    const schema = schemaOf(answer.content);
    if (example) parts.push(block(example.value));
    else if (schema) parts.push(block(schema));
  }
  return `${parts.join('\n\n')}\n`;
}
