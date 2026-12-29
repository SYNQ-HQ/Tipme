import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { forbiddenIn } from './forbidden.mjs';

// The page people copy prompts from, and the skill file their assistant loads. Both are read by a
// machine that does what they say, so what they say is held to the API and the guides.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const content = join(docs, 'content', 'docs');
const read = (path) => readFileSync(join(docs, path), 'utf8');
const page = read('content/docs/build-with-ai.mdx');
const skill = read('public/skills/tipme/SKILL.md');
const openapi = JSON.parse(read('../../docs/api/public-openapi.json'));

const prompts = [
  ...page.matchAll(/^```txt title="([^"]+)"[^\n]*\n([\s\S]*?)^```$/gm),
].map(([, title, body]) => ({ title, body }));
const prompt = (title) =>
  prompts.find((p) => p.title === title)?.body ?? assert.fail(title);
const TEXTS = () => [
  ...prompts.map((p) => [p.title, p.body]),
  ['skill', skill],
];

test('there is a prompt for each job, and one that only reviews', () => {
  assert.deepEqual(
    prompts.map((p) => p.title),
    [
      'Add a tip button',
      'Take a tip through checkout',
      'Handle webhooks',
      'Show my tips',
      'Review before going live',
    ],
  );
  assert.match(prompt('Review before going live'), /don't change any code/i);
});

test('every docs address in a prompt or the skill is a page we have, as Markdown', () => {
  let links = 0;
  for (const [name, text] of TEXTS())
    for (const [, path] of text.matchAll(
      /https:\/\/docs\.usetipme\.xyz\/([\w/-]*\.\w+)/g,
    )) {
      links += 1;
      if (['llms.txt', 'openapi.json'].includes(path)) continue;
      assert.match(path, /\.md$/, `${name}: ${path}`);
      const slug = path.replace(/\.md$/, '');
      const reference = /^reference\/(get|post)-/.test(slug);
      assert.ok(
        reference || existsSync(join(content, `${slug}.mdx`)),
        `${name}: ${path}`,
      );
    }
  assert.ok(links > 10);
});

test('every route named is in the API', () => {
  const routes = new Set(
    Object.entries(openapi.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`),
    ),
  );
  for (const [name, text] of TEXTS())
    for (const [route] of text.matchAll(/\b(?:GET|POST) \/v1\/[\w/{}]+/g))
      assert.ok(routes.has(route), `${name}: ${route}`);
});

test('the checkout prompt and the skill carry the rules that keep money right', () => {
  for (const [name, text] of [
    ['checkout', prompt('Take a tip through checkout')],
    ['skill', skill],
  ])
    for (const rule of [
      /TIPME_SECRET_KEY/,
      /tm_test_sk_/,
      /Idempotency-Key/,
      /kobo/,
      /return (link|address|page)[^.]*(never|not) proof/i,
      /saved on the order/i,
      /`?paying`?/,
      /don't invent/i,
    ])
      assert.match(text.replace(/\s+/g, ' '), rule, name);
});

test('the webhook prompt and the skill say how to check and handle a delivery', () => {
  for (const [name, text] of [
    ['webhooks', prompt('Handle webhooks')],
    ['skill', skill],
  ])
    for (const rule of [
      /TipMe-Signature/,
      /raw body/i,
      /five minutes/i,
      /two `?v1`? values/i,
      /checkout\.paid/,
      /once per checkout/i,
      /event('s)? id/i,
      /10 seconds/,
      /`?ping`?/,
    ])
      assert.match(text.replace(/\s+/g, ' '), rule, name);
});

test('no prompt asks for a key in the chat, and none builds what is not open', () => {
  for (const [name, text] of TEXTS()) {
    assert.doesNotMatch(text, /tm_(test|live)_(sk|pk)_[A-Za-z0-9]/, name);
    assert.doesNotMatch(text, /oauth|app_fee/i, name);
    assert.deepEqual(forbiddenIn(text), [], name);
  }
  assert.match(page, /never paste (a|your) (secret )?key into a chat/i);
  assert.match(page, /Connect with TipMe[^\n]*not open yet/i);
});

test('the skill is a valid skill: a name, a description that says when, and a short body', () => {
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill) ?? [];
  assert.ok(front, 'front matter');
  assert.match(front, /^name: tipme$/m);
  const description = /^description: (.+)$/m.exec(front)?.[1] ?? '';
  assert.ok(description.length > 60 && description.length <= 1024);
  assert.match(description, /Use (it )?when/);
  assert.ok(body.split('\n').length < 200, 'short enough to always load');
});

test('the page installs the skill where each assistant looks', () => {
  for (const path of [
    '.claude/skills/tipme/SKILL.md', // Claude Code
    '.cursor/skills/tipme/SKILL.md', // Cursor
    '.github/skills/tipme/SKILL.md', // GitHub Copilot
    '.agents/skills/tipme/SKILL.md', // Codex
  ])
    assert.ok(page.includes(path), path);
  assert.ok(
    page.includes('https://docs.usetipme.xyz/skills/tipme/SKILL.md'),
    'the address',
  );
});

// What the trial runs had to guess (29 Dec 2026): each prompt now says it.
test('the prompts settle what an assistant would otherwise guess', () => {
  const flat = (title) => prompt(title).replace(/\s+/g, ' ');
  const hooks = flat('Handle webhooks');
  assert.match(hooks, /answer 400/i);
  assert.match(hooks, /answer 200[^.]*(doesn't match|no order)/i);
  assert.match(hooks, /answer 500/i);
  assert.match(flat('Take a tip through checkout'), /pretend TipMe/);
  assert.match(flat('Show my tips'), /\[(don't )?show supporters' names\]/i);
  assert.match(flat('Add a tip button'), /Content-Security-Policy/);
  assert.match(skill, /return page and the webhook/i);
});
