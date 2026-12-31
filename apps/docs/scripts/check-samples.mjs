// Runs the code samples in the guides, in every language, against a pretend TipMe API on this computer.
// Run it when a sample changes: `pnpm --filter @tipme/docs samples` (all) or `… samples go ruby` (some).
// It is not part of the pull request checks: it needs each language installed. A language that isn't
// here is named as SKIPPED, and the command fails, unless you leave it out of the list.
//
// PHP, C# and Rust can run in a container instead: SAMPLES_DOCKER=1 uses the images below, if you have
// already pulled them (Rust downloads its libraries inside its own). Java and Kotlin need SAMPLES_JACKSON, a folder holding the jackson-core, -databind and
// -annotations jars. Python needs `requests`. SAMPLES_KOTLINC names the Kotlin compiler if it
// isn't on the PATH. Rust on this computer runs with SAMPLES_CARGO=1: the first
// run downloads its libraries.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PHP_IMAGE = 'php:8.4-cli-alpine';
const DOTNET_IMAGE = 'mcr.microsoft.com/dotnet/sdk:8.0-alpine';
const RUST_IMAGE = 'rust:1-slim';
const rustHere = () => has('cargo') && Boolean(process.env.SAMPLES_CARGO);
const docs = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'content',
  'docs',
);

/** The samples: one group of tabs each, in page order. */
const GROUPS = {
  me: ['quick-start', 0],
  create: ['guides/checkouts', 0],
  read: ['guides/checkouts', 1],
  retry: ['guides/idempotency', 0],
  verify: ['guides/webhooks', 0],
  tips: ['guides/reading-tips', 0],
  limit: ['guides/rate-limits', 0],
};

function samplesOf(tab) {
  const found = {};
  for (const [name, [page, at]] of Object.entries(GROUPS)) {
    const text = readFileSync(join(docs, `${page}.mdx`), 'utf8');
    const groups = [
      ...text.matchAll(/(?:^```\w+ tab="[^\n]*\n[\s\S]*?^```\n*)+/gm),
    ];
    const block = [
      ...(groups[at]?.[0] ?? '').matchAll(
        /^```\w+ tab="([^"]+)"[^\n]*\n([\s\S]*?)^```/gm,
      ),
    ].find(([, name]) => name === tab);
    if (block) found[name] = block[2];
  }
  return found;
}

// ---------------------------------------------------------------- The pretend API

const CHECKOUT = {
  id: 'chk_1',
  url: 'https://usetipme.xyz/pay/chk_1',
  status: 'paid',
  amount: '500000',
  currency: 'NGN',
};
const CURSOR = 'a+b/c=&d';
const faults = [];
const seen = new Map();

function answer(req, raw) {
  const [, scenario, lang] =
    /^Bearer key_(\w+)_(\w+)$/.exec(req.headers.authorization ?? '') ?? [];
  if (!scenario) return [401, { error: { code: 'UNAUTHENTICATED' } }];
  const key = `${scenario} ${lang}`;
  const nth = (seen.get(key) ?? 0) + 1;
  seen.set(key, nth);
  const url = new URL(req.url, 'http://x');
  const refuse = (status, code, headers) => [
    status,
    { error: { code, message: 'Said by the pretend API.' } },
    headers,
  ];
  const expect = (ok, what) =>
    ok || faults.push(`${lang} ${scenario}: ${what}`);

  if (req.method === 'POST' && url.pathname === '/v1/checkouts') {
    const body = JSON.parse(raw);
    expect(/^application\/json/.test(req.headers['content-type']), 'JSON type');
    expect(body.amount === '500000', 'the amount is a string of kobo');
    if (scenario === 'refused') return refuse(400, 'AMOUNT_BELOW_MINIMUM');
    if (scenario === 'retry') {
      const sent = `${req.headers['idempotency-key']} ${raw}`;
      if (nth === 1) seen.set(`${key} sent`, sent);
      expect(req.headers['idempotency-key'], 'a key is sent');
      expect(seen.get(`${key} sent`) === sent, 'the same key and body again');
      if (nth === 1) return refuse(503, 'DEPENDENCY_UNAVAILABLE');
      if (nth === 2) return refuse(429, 'RATE_LIMITED', { 'Retry-After': '1' });
      if (nth === 3 && lang !== 'curl') return null; // the connection drops
    } else {
      expect(
        req.headers['idempotency-key'] === 'order-1042-1',
        'the saved key',
      );
      expect(body.metadata.order_id === '1042', 'the order id');
    }
    return [201, { data: { ...CHECKOUT, status: 'pending' } }];
  }
  if (url.pathname === '/v1/me') return [200, { data: { object: 'account' } }];
  if (url.pathname.startsWith('/v1/checkouts/')) {
    if (scenario === 'missing') return refuse(404, 'NOT_FOUND');
    const status = scenario === 'pending' ? 'pending' : 'paid';
    return [200, { data: { ...CHECKOUT, status } }];
  }
  if (url.pathname === '/v1/tips') {
    if (scenario === 'limited' && nth === 1)
      return refuse(429, 'RATE_LIMITED', { 'Retry-After': '1' });
    if (scenario === 'long')
      return refuse(429, 'RATE_LIMITED', { 'Retry-After': '3600' });
    if (scenario === 'open') return refuse(429, 'TOO_MANY_OPEN_CHECKOUTS');
    if (scenario === 'refused') return refuse(403, 'SCOPE_MISSING');
    const cursor = url.searchParams.get('cursor');
    if (cursor === CURSOR)
      return [200, { data: [{ id: 'tip_3' }], next_cursor: null }];
    expect(cursor === null, `an unknown cursor: ${cursor}`);
    return [
      200,
      { data: [{ id: 'tip_1' }, { id: 'tip_2' }], next_cursor: CURSOR },
    ];
  }
  return refuse(404, 'NOT_FOUND');
}

const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const said = answer(req, raw);
    if (!said) return req.socket.destroy();
    const [status, body, headers] = said;
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  });
});

// ---------------------------------------------------------------- Signatures

const NOW = 1_765_900_000;
const BODY = '{"id":"evt_1","name":"Bọ́lá"}';
const sign = (secret, t = NOW, body = BODY) =>
  createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
/** [header, secret, whether it passes] */
const SIGNATURES = [
  [`t=${NOW},v1=${sign('new')}`, 'new', true],
  [`t=${NOW},v1=${sign('old')},v1=${sign('new')}`, 'old', true],
  [`t=${NOW},v1=${sign('old')},v1=${sign('new')}`, 'new', true],
  [`t=${NOW},v1=${sign('old')}`, 'new', false],
  [`t=${NOW},v1=${sign('new', NOW, `${BODY} `)}`, 'new', false],
  [`t=${NOW - 301},v1=${sign('new', NOW - 301)}`, 'new', false],
  [`t=${NOW + 301},v1=${sign('new', NOW + 301)}`, 'new', false],
  [`t=${NOW - 299},v1=${sign('new', NOW - 299)}`, 'new', true],
  [`v1=${sign('new')}`, 'new', false],
  [`t=${NOW}`, 'new', false],
  [`t=${NOW},v1=zz`, 'new', false],
  ['t=,v1=', 'new', false],
  ['garbage', 'new', false],
  ['', 'new', false],
];
const WANTED = {
  create: 'chk_1',
  refused: 'AMOUNT_BELOW_MINIMUM',
  paid: 'true',
  pending: 'false',
  missing: 'false',
  otheramount: 'false',
  retry: '201',
  tips: '3',
  tipsrefused: 'SCOPE_MISSING',
  limited: '200',
  open: '429',
  long: '429',
  verify: SIGNATURES.map(([, , ok]) => (ok ? '1' : '0')).join(''),
};

// ---------------------------------------------------------------- Each language

const run = (cmd, args, options = {}) =>
  new Promise((resolve, reject) =>
    execFile(
      cmd,
      args,
      { timeout: 240_000, maxBuffer: 1 << 24, ...options },
      (error, stdout, stderr) =>
        error
          ? reject(new Error(`${error.message}\n${stdout}\n${stderr}`))
          : resolve(stdout),
    ),
  );
const KOTLINC = process.env.SAMPLES_KOTLINC ?? 'kotlinc';
const jackson = () =>
  readdirSync(process.env.SAMPLES_JACKSON)
    .filter((f) => /^jackson-(core|databind|annotations)-.*\.jar$/.test(f))
    .map((f) => join(process.env.SAMPLES_JACKSON, f));
const has = (cmd, args = ['--version']) => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const hasImage = (image) =>
  Boolean(process.env.SAMPLES_DOCKER) &&
  has('docker', ['image', 'inspect', image]);
const inDocker = (image, dir, args, env) =>
  run('docker', [
    'run',
    '--rm',
    '-v',
    `${dir}:/w`,
    '-w',
    '/w',
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    image,
    ...args,
  ]);
const headers = SIGNATURES.map(([h]) => h);
const secrets = SIGNATURES.map(([, s]) => s);
const str = (v) => JSON.stringify(v);
const list = (values) => values.map(str).join(', ');
/** A body inside the last `}` of a class. */
const into = (type, extra) => type.replace(/\}\s*$/, `\n${extra}\n}\n`);

/**
 * Each: tab, whether it can run here, and a run that writes files, then prints `name=value` lines.
 * `me` is run alone. The secret key names the scenario, so the pretend API knows what to say.
 */
const LANGUAGES = {
  curl: {
    here: () => has('curl'),
    async run(s, { put, dir }) {
      const lines = [];
      const sh = async (name, code, key) => {
        put(
          `${name}.sh`,
          code.replace(/^curl /m, 'curl -s -w "\\n%{http_code}" '),
        );
        const out = await run('bash', [join(dir, `${name}.sh`)], {
          env: {
            ...process.env,
            TIPME_SECRET_KEY: `key_${key}_curl`,
            CHECKOUT_ID: 'chk_1',
          },
        });
        const parts = out.trim().split('\n');
        // curl prints the answer to every try, one after the other: only the last one counts.
        return [
          parts.at(-1),
          JSON.parse(
            parts
              .at(-2)
              .split(/(?<=\})(?=\{)/)
              .at(-1),
          ),
        ];
      };
      const [, me] = await sh('me', s.me, 'me');
      lines.push(`me=${me.data.object}`);
      const [, made] = await sh('create', s.create, 'create');
      lines.push(`create=${made.data.id}`);
      const [, read] = await sh('read', s.read, 'paid');
      lines.push(`paid=${read.data.status === 'paid'}`);
      const [again] = await sh('retry', s.retry, 'retry');
      lines.push(`retry=${again}`);
      const [, tips] = await sh('tips', s.tips, 'tips');
      lines.push(`tips=${tips.data.length + 1}`);
      const [limited] = await sh('limit', s.limit, 'limited');
      lines.push(`limited=${limited}`);
      return lines.join('\n');
    },
    skip: [
      'refused',
      'pending',
      'missing',
      'otheramount',
      'tipsrefused',
      'open',
      'long',
      'verify',
    ],
  },
  JavaScript: {
    here: () => true,
    async run(s, { put, dir, env }) {
      put('me.mjs', s.me);
      put(
        'main.mjs',
        `import { randomUUID } from 'node:crypto';
${s.verify}
${s.limit}
${s.tips}
const key = (name) => (process.env.TIPME_SECRET_KEY = 'key_' + name + '_js');
const say = (name, value) => console.log(name + '=' + value);
const saveCheckoutId = async () => {}, saveOrder = async () => {};
const create = async (order) => { ${s.create}\nreturn checkout; };
const read = async (order) => { ${s.read}\nreturn paid; };
const retry = async (order, checkoutBody) => { ${s.retry.replace(/^import .*$/m, '')} };
const fails = async (run) => { try { await run(); return 'none'; } catch (e) { return e.message.split(':')[0]; } };
const order = { id: 1042, idempotencyKey: 'order-1042-1', checkoutId: 'chk_1', amountKobo: '500000' };
key('create'); say('create', (await create(order)).id);
key('refused'); say('refused', await fails(() => create(order)));
key('paid'); say('paid', await read(order));
say('otheramount', await read({ ...order, amountKobo: '1' }));
key('pending'); say('pending', await read(order));
key('missing'); say('missing', await read(order).catch(() => false));
key('retry'); say('retry', (await retry({ id: 1 }, { amount: '500000' })).status);
key('tips'); say('tips', (await allTips()).length);
key('refused'); say('tipsrefused', await fails(allTips));
for (const name of ['limited', 'open', 'long'])
  say(name, (await callTipMe('https://open.usetipme.xyz/v1/tips', { headers: { Authorization: 'Bearer key_' + name + '_js' } })).status);
const H = [${list(headers)}], S = [${list(secrets)}];
say('verify', H.map((h, i) => (verifyTipMeSignature(${str(BODY)}, h, S[i], ${NOW}000) ? 1 : 0)).join(''));
`,
      );
      const me = await run('node', [join(dir, 'me.mjs')], { env });
      return `${me.includes("object: 'account'") ? 'me=account' : me}\n${await run('node', [join(dir, 'main.mjs')], { env })}`;
    },
  },
  // Type-checked as strictly as TypeScript goes, then run by Node, which strips the types.
  TypeScript: {
    here: () => Number(process.versions.node.split('.')[0]) >= 24,
    async run(s, { put, dir, env }) {
      const checkout = /^type Checkout = \{[\s\S]*?^\};$/m.exec(s.create)[0];
      const imports = (code) => code.replace(/^import .*$/gm, '');
      put('package.json', '{"type":"module"}');
      put(
        'tsconfig.json',
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noUncheckedIndexedAccess: true,
            exactOptionalPropertyTypes: true,
            erasableSyntaxOnly: true,
            noEmit: true,
            target: 'es2023',
            module: 'nodenext',
            types: ['node'],
            typeRoots: [join(docs, '..', '..', 'node_modules', '@types')],
          },
        }),
      );
      put('me.ts', `${s.me}\nexport {};\n`);
      put(
        'main.ts',
        `import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
${imports(s.verify)}
${s.limit}
${s.tips}
${checkout}
const saveOrder = async (_: unknown) => {}, saveCheckoutId = async (_id: number, _checkout: string) => {};
${imports(s.retry)}
type Paid = { id: number; idempotencyKey: string; checkoutId: string; amountKobo: string };
const key = (name: string) => (process.env.TIPME_SECRET_KEY = 'key_' + name + '_ts');
const say = (name: string, value: unknown) => console.log(name + '=' + value);
const create = async (order: Paid) => { ${s.create}\nreturn checkout; };
const read = async (order: Paid) => { ${s.read}\nreturn paid; };
const fails = async (run: () => Promise<unknown>) => { try { await run(); return 'none'; } catch (e) { return (e as Error).message.split(':')[0]; } };
const order: Paid = { id: 1042, idempotencyKey: 'order-1042-1', checkoutId: 'chk_1', amountKobo: '500000' };
key('create'); say('create', (await create(order)).id);
key('refused'); say('refused', await fails(() => create(order)));
key('paid'); say('paid', await read(order));
say('otheramount', await read({ ...order, amountKobo: '1' }));
key('pending'); say('pending', await read(order));
key('missing'); say('missing', await read(order));
key('retry'); say('retry', (await makeCheckout({ id: 1 }, { amount: '500000' })).status);
key('tips'); say('tips', (await allTips()).length);
key('refused'); say('tipsrefused', await fails(allTips));
for (const name of ['limited', 'open', 'long'])
  say(name, (await callTipMe('https://open.usetipme.xyz/v1/tips', { headers: { Authorization: 'Bearer key_' + name + '_ts' } })).status);
const H = [${list(headers)}], S = [${list(secrets)}];
say('verify', H.map((h, i) => (verifyTipMeSignature(${str(BODY)}, h, S[i] ?? '', ${NOW}000) ? 1 : 0)).join(''));
if (verifyTipMeSignature('', undefined, 's')) say('verify', 'undefined passed');
`,
      );
      const tsc = join(docs, '..', '..', 'node_modules/typescript/bin/tsc');
      const [, me, main] = await Promise.all([
        run('node', [tsc, '-p', dir]),
        run('node', [join(dir, 'me.ts')], { env }),
        run('node', [join(dir, 'main.ts')], { env }),
      ]);
      return `${me.includes("object: 'account'") ? 'me=account' : me}\n${main}`;
    },
  },
  Python: {
    here: () => has('python3', ['-c', 'import requests']),
    async run(s, { put, dir, env }) {
      put('me.py', s.me);
      const fn = (name, arg, code, result) =>
        `def ${name}(${arg}):\n${code.replace(/^(?=.)/gm, '    ')}\n    return ${result}\n`;
      put(
        'main.py',
        `import os
def save_checkout_id(*_): pass
def save_order(*_): pass
${s.verify}
${s.limit}
${s.tips}
${s.retry}
${fn('create', 'order', s.create, 'checkout')}
${fn('read', 'order', s.read, 'paid')}
def key(name): os.environ["TIPME_SECRET_KEY"] = "key_" + name + "_python"
def say(name, value): print(f"{name}={value}")
def fails(run):
    try:
        run()
        return "none"
    except RuntimeError as e:
        return str(e).split(":")[0]
order = {"id": 1042, "idempotency_key": "order-1042-1", "checkout_id": "chk_1", "amount_kobo": "500000"}
key("create"); say("create", create(order)["id"])
key("refused"); say("refused", fails(lambda: create(order)))
key("paid"); say("paid", str(read(order)).lower())
say("otheramount", str(read({**order, "amount_kobo": "1"})).lower())
key("pending"); say("pending", str(read(order)).lower())
key("missing"); say("missing", str(read(order)).lower())
key("retry"); say("retry", make_checkout({"id": 1}, {"amount": "500000"}).status_code)
key("tips"); say("tips", len(all_tips()))
key("refused"); say("tipsrefused", fails(all_tips))
for name in ["limited", "open", "long"]:
    say(name, call_tipme("GET", "https://open.usetipme.xyz/v1/tips", headers={"Authorization": f"Bearer key_{name}_python"}).status_code)
H, S = [${list(headers)}], [${list(secrets)}]
say("verify", "".join("1" if verify_tipme_signature(${str(BODY)}.encode(), h, s, ${NOW}) else "0" for h, s in zip(H, S)))
`,
      );
      const me = await run('python3', [join(dir, 'me.py')], { env });
      return `${me.includes("'object': 'account'") ? 'me=account' : me}\n${await run('python3', [join(dir, 'main.py')], { env })}`;
    },
  },
  PHP: {
    here: () => has('php') || hasImage(PHP_IMAGE),
    docker: () => !has('php'),
    async run(s, { put, dir, env, docker }) {
      const bare = (code) => code.replace(/^<\?php\n/, '');
      const fn = (name, code, result) =>
        `function ${name}($order) {\n${bare(code)}\nreturn ${result};\n}\n`;
      const php = (file) =>
        docker
          ? inDocker(PHP_IMAGE, dir, ['php', file], {
              TIPME_SECRET_KEY: env.TIPME_SECRET_KEY,
            })
          : run('php', [join(dir, file)], { env });
      const quote = (v) => `'${v}'`;
      put('me.php', s.me);
      put(
        'main.php',
        `<?php
error_reporting(E_ALL);
set_error_handler(function ($no, $text) { throw new ErrorException($text); }, E_ALL & ~E_DEPRECATED);
function saveCheckoutId(...$x) {}
function saveOrder(...$x) {}
${bare(s.verify)}
${bare(s.limit)}
${bare(s.tips)}
${bare(s.retry)}
${fn('create', s.create, '$checkout')}
${fn('readIt', s.read, '$paid')}
function use_key($name) { putenv("TIPME_SECRET_KEY=key_{$name}_php"); }
function say($name, $value) { echo $name, '=', is_bool($value) ? ($value ? 'true' : 'false') : $value, "\\n"; }
function fails($run) { try { $run(); return 'none'; } catch (RuntimeException $e) { return explode(':', $e->getMessage())[0]; } }
$order = ['id' => 1042, 'idempotency_key' => 'order-1042-1', 'checkout_id' => 'chk_1', 'amount_kobo' => '500000'];
use_key('create'); say('create', create($order)['id']);
use_key('refused'); say('refused', fails(fn() => create($order)));
use_key('paid'); say('paid', readIt($order));
say('otheramount', readIt(['amount_kobo' => '1'] + $order));
use_key('pending'); say('pending', readIt($order));
use_key('missing'); say('missing', readIt($order));
use_key('retry'); say('retry', makeCheckout(['id' => 1], ['amount' => '500000'])['status']);
use_key('tips'); say('tips', count(allTips()));
use_key('refused'); say('tipsrefused', fails(fn() => allTips()));
foreach (['limited', 'open', 'long'] as $name)
    say($name, callTipMe('https://open.usetipme.xyz/v1/tips', [CURLOPT_HTTPHEADER => ["Authorization: Bearer key_{$name}_php"]])['status']);
$H = [${headers.map(quote).join(', ')}]; $S = [${secrets.map(quote).join(', ')}];
$out = '';
foreach ($H as $i => $h) $out .= verifyTipMeSignature(${quote(BODY)}, $h, $S[$i], ${NOW}) ? '1' : '0';
say('verify', $out);
if (verifyTipMeSignature('x', null, 's')) say('verify', 'null passed');
`,
      );
      const me = await php('me.php');
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${await php('main.php')}`;
    },
  },
  Go: {
    here: () => has('go', ['version']),
    async run(s, { put, dir, env }) {
      const main = (code) => code.replace(/^package shop$/m, 'package main');
      put('go.mod', 'module samples\n\ngo 1.21\n');
      put('me/main.go', s.me);
      const helper = `package main
import ("fmt"; "os"; "strings")
var _ = strings.Split
func key(name string) { os.Setenv("TIPME_SECRET_KEY", "key_"+name+"_go") }
func say(name string, value any) { fmt.Printf("%s=%v\\n", name, value) }
func why(err error) string { if err == nil { return "none" }; return strings.Split(err.Error(), ":")[0] }
`;
      put('checkouts/create.go', `${main(s.create)}\n${s.read}`);
      put('checkouts/helper.go', helper);
      put(
        'checkouts/main.go',
        `package main
type Order struct { ID, IdempotencyKey, CheckoutID, AmountKobo string }
func main() {
  order := Order{"1042", "order-1042-1", "chk_1", "500000"}
  key("create"); made, _ := createCheckout(order); say("create", made.ID)
  key("refused"); _, err := createCheckout(order); say("refused", why(err))
  key("paid"); paid, _ := isPaid(order); say("paid", paid)
  other := order; other.AmountKobo = "1"; paid, _ = isPaid(other); say("otheramount", paid)
  key("pending"); paid, _ = isPaid(order); say("pending", paid)
  key("missing"); paid, _ = isPaid(order); say("missing", paid)
}`,
      );
      put('retry/retry.go', main(s.retry));
      put('retry/helper.go', helper);
      put(
        'retry/main.go',
        `package main
type Order struct { IdempotencyKey string }
func saveOrder(*Order) error { return nil }
func main() {
  key("retry"); res, err := makeCheckout(&Order{}, []byte(\`{"amount":"500000"}\`))
  if err != nil { say("retry", err); return }
  say("retry", res.StatusCode)
}`,
      );
      put('tips/tips.go', main(s.tips));
      put('tips/helper.go', helper);
      put(
        'tips/main.go',
        `package main
func main() {
  key("tips"); tips, _ := allTips(); say("tips", len(tips))
  key("refused"); _, err := allTips(); say("tipsrefused", why(err))
}`,
      );
      put('limit/limit.go', main(s.limit));
      put('limit/helper.go', helper);
      put(
        'limit/main.go',
        `package main
func main() {
  for _, name := range []string{"limited", "open", "long"} {
    req, _ := http.NewRequest("GET", "https://open.usetipme.xyz/v1/tips", nil)
    req.Header.Set("Authorization", "Bearer key_"+name+"_go")
    res, err := callTipMe(http.DefaultClient, req, 3)
    if err != nil { say(name, err); continue }
    say(name, res.StatusCode)
  }
}`.replace('package main\n', 'package main\nimport "net/http"\n'),
      );
      put('verify/verify.go', main(s.verify));
      put('verify/helper.go', helper);
      put(
        'verify/main.go',
        `package main
import "time"
func main() {
  h := []string{${list(headers)}}
  s := []string{${list(secrets)}}
  out := ""
  for i := range h {
    if verifyTipMeSignature([]byte(${str(BODY)}), h[i], s[i], time.Unix(${NOW}, 0)) { out += "1" } else { out += "0" }
  }
  say("verify", out)
}`,
      );
      await run('go', ['vet', './...'], { cwd: dir, env });
      let out = '';
      const me = await run('go', ['run', './me'], { cwd: dir, env });
      out += me.includes('"object":"account"') ? 'me=account\n' : me;
      for (const part of ['checkouts', 'retry', 'tips', 'limit', 'verify'])
        out += await run('go', ['run', `./${part}`], { cwd: dir, env });
      return out;
    },
  },
  Java: {
    here: () => has('java') && Boolean(process.env.SAMPLES_JACKSON),
    async run(s, { put, dir, env }) {
      const jars = jackson();
      // The key is read from the environment, which a running program can't change: read ours instead.
      const mine = (code) =>
        code.replaceAll('System.getenv("TIPME_SECRET_KEY")', 'Keys.now');
      const keys = `class Keys { static String now;
  static void use(String name) { now = "key_" + name + "_java"; }
  static void say(String name, Object value) { System.out.println(name + "=" + value); }
  interface Run { Object run() throws Exception; }
  static String why(Run r) { try { r.run(); return "none"; } catch (Exception e) { return e.getMessage().split(":")[0]; } } }`;
      put('me/Me.java', s.me);
      put('a/Keys.java', keys);
      put('a/MakeCheckout.java', mine(into(s.create, s.read)));
      put('a/ReadTips.java', mine(s.tips));
      put('a/RateLimited.java', mine(s.limit));
      put('a/TipMeSignature.java', s.verify);
      put(
        'a/Main.java',
        `import java.net.URI; import java.net.http.HttpRequest;
record Order(String id, String idempotencyKey, String checkoutId, String amountKobo) {}
public class Main { public static void main(String[] a) throws Exception {
  Order order = new Order("1042", "order-1042-1", "chk_1", "500000");
  Keys.use("create"); Keys.say("create", MakeCheckout.createCheckout(order).get("id").asText());
  Keys.use("refused"); Keys.say("refused", Keys.why(() -> MakeCheckout.createCheckout(order)));
  Keys.use("paid"); Keys.say("paid", MakeCheckout.isPaid(order));
  Keys.say("otheramount", MakeCheckout.isPaid(new Order("1042", "k", "chk_1", "1")));
  Keys.use("pending"); Keys.say("pending", MakeCheckout.isPaid(order));
  Keys.use("missing"); Keys.say("missing", MakeCheckout.isPaid(order));
  Keys.use("tips"); Keys.say("tips", ReadTips.allTips().size());
  Keys.use("refused"); Keys.say("tipsrefused", Keys.why(() -> ReadTips.allTips()));
  for (String name : new String[] {"limited", "open", "long"})
    Keys.say(name, RateLimited.callTipMe(HttpRequest.newBuilder(URI.create("https://open.usetipme.xyz/v1/tips"))
        .header("Authorization", "Bearer key_" + name + "_java").build(), 3).statusCode());
  String[] h = {${list(headers)}}, s = {${list(secrets)}};
  StringBuilder out = new StringBuilder();
  for (int i = 0; i < h.length; i++)
    out.append(TipMeSignature.verify(${str(BODY)}.getBytes("UTF-8"), h[i], s[i], ${NOW}L) ? 1 : 0);
  Keys.say("verify", out);
  if (TipMeSignature.verify(new byte[0], null, "s", 0)) Keys.say("verify", "null passed");
} }`,
      );
      put('b/Keys.java', keys);
      put(
        'b/RetryCheckout.java',
        mine(into(s.retry, 'static void saveOrder(Order order) {}')),
      );
      put(
        'b/Main.java',
        `class Order { String idempotencyKey; }
public class Main { public static void main(String[] a) throws Exception {
  Keys.use("retry"); Keys.say("retry", RetryCheckout.makeCheckout(new Order(), "{\\"amount\\":\\"500000\\"}").statusCode());
} }`,
      );
      const build = async (part) => {
        const cp = [join(dir, part), ...jars].join(':');
        const files = readdirSync(join(dir, part)).map((f) =>
          join(dir, part, f),
        );
        const flags = ['-Xlint:all', '-encoding', 'UTF-8', '--release', '17'];
        await run('javac', [...flags, '-cp', cp, ...files], { env });
        return run('java', ['-cp', cp, 'Main'], { env });
      };
      const me = await run('java', [join(dir, 'me', 'Me.java')], { env });
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${await build('a')}${await build('b')}`;
    },
  },
  'C#': {
    here: () => has('dotnet') || hasImage(DOTNET_IMAGE),
    docker: () => !has('dotnet'),
    async run(s, { put, dir, env, docker }) {
      const project = `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType>
<TargetFramework>net8.0</TargetFramework><RollForward>Major</RollForward><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
<TreatWarningsAsErrors>true</TreatWarningsAsErrors><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup></Project>`;
      const dotnet = (part) =>
        docker
          ? inDocker(
              DOTNET_IMAGE,
              dir,
              ['dotnet', 'run', '--project', `${part}/${part}.csproj`],
              { TIPME_SECRET_KEY: env.TIPME_SECRET_KEY },
            )
          : run('dotnet', ['run', '--project', join(dir, part)], { env });
      const helper = `static class Keys {
  public static void Use(string name) => Environment.SetEnvironmentVariable("TIPME_SECRET_KEY", $"key_{name}_csharp");
  public static void Say(string name, object? value) => Console.WriteLine($"{name}={(value is bool b ? (b ? "true" : "false") : value)}");
  public static async Task<string> Why(Func<Task> run) { try { await run(); return "none"; } catch (InvalidOperationException e) { return e.Message.Split(':')[0]; } }
}`;
      put('me/me.csproj', project);
      put('me/Program.cs', s.me);
      put('a/a.csproj', project);
      put('a/Keys.cs', helper);
      put('a/MakeCheckout.cs', into(s.create, s.read));
      put('a/ReadTips.cs', s.tips);
      put('a/RateLimited.cs', s.limit);
      put('a/TipMeSignature.cs', s.verify);
      put(
        'a/Program.cs',
        `using System.Text;
var order = new Order("1042", "order-1042-1", "chk_1", "500000");
Keys.Use("create"); Keys.Say("create", (await MakeCheckout.CreateCheckoutAsync(order)).GetProperty("id").GetString());
Keys.Use("refused"); Keys.Say("refused", await Keys.Why(() => MakeCheckout.CreateCheckoutAsync(order)));
Keys.Use("paid"); Keys.Say("paid", await MakeCheckout.IsPaidAsync(order));
Keys.Say("otheramount", await MakeCheckout.IsPaidAsync(order with { AmountKobo = "1" }));
Keys.Use("pending"); Keys.Say("pending", await MakeCheckout.IsPaidAsync(order));
Keys.Use("missing"); Keys.Say("missing", await MakeCheckout.IsPaidAsync(order));
Keys.Use("tips"); Keys.Say("tips", (await ReadTips.AllTipsAsync()).Count);
Keys.Use("refused"); Keys.Say("tipsrefused", await Keys.Why(() => ReadTips.AllTipsAsync()));
foreach (var name in new[] { "limited", "open", "long" })
{
    using var res = await RateLimited.CallTipMeAsync(() =>
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "https://open.usetipme.xyz/v1/tips");
        request.Headers.Add("Authorization", $"Bearer key_{name}_csharp");
        return request;
    });
    Keys.Say(name, (int)res.StatusCode);
}
string[] h = [${list(headers)}], s = [${list(secrets)}];
var now = DateTimeOffset.FromUnixTimeSeconds(${NOW});
Keys.Say("verify", string.Concat(h.Select((x, i) => TipMeSignature.Verify(Encoding.UTF8.GetBytes(${str(BODY)}), x, s[i], now) ? "1" : "0")));
if (TipMeSignature.Verify([], null, "s", now)) Keys.Say("verify", "null passed");
record Order(string Id, string IdempotencyKey, string CheckoutId, string AmountKobo);`,
      );
      put('b/b.csproj', project);
      put('b/Keys.cs', helper);
      put(
        'b/RetryCheckout.cs',
        into(
          s.retry,
          'static Task SaveOrderAsync(Order order) => Task.CompletedTask;',
        ),
      );
      put(
        'b/Program.cs',
        `Keys.Use("retry");
using var res = await RetryCheckout.MakeCheckoutAsync(new Order(), "{\\"amount\\":\\"500000\\"}");
Keys.Say("retry", (int)res.StatusCode);
class Order { public string? IdempotencyKey { get; set; } }`,
      );
      const me = await dotnet('me');
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${await dotnet('a')}${await dotnet('b')}`;
    },
  },
  Ruby: {
    here: () => has('ruby'),
    async run(s, { put, dir, env }) {
      put('me.rb', s.me);
      put(
        'main.rb',
        `# encoding: utf-8
${s.verify}
${s.create}
${s.read}
${s.retry}
${s.tips}
${s.limit}
def save_order(_order); end
def key(name) = ENV['TIPME_SECRET_KEY'] = "key_#{name}_ruby"
def say(name, value) = puts("#{name}=#{value}")
def fails
  yield
  'none'
rescue RuntimeError => e
  e.message.split(':').first
end
order = { id: 1042, idempotency_key: 'order-1042-1', checkout_id: 'chk_1', amount_kobo: '500000' }
key('create'); say('create', create_checkout(order)['id'])
key('refused'); say('refused', fails { create_checkout(order) })
key('paid'); say('paid', paid?(order))
say('otheramount', paid?(order.merge(amount_kobo: '1')))
key('pending'); say('pending', paid?(order))
key('missing'); say('missing', paid?(order))
key('retry'); say('retry', make_checkout({ id: 1 }, { amount: '500000' }).code)
key('tips'); say('tips', all_tips.length)
key('refused'); say('tipsrefused', fails { all_tips })
%w[limited open long].each do |name|
  uri = URI('https://open.usetipme.xyz/v1/tips')
  request = Net::HTTP::Get.new(uri)
  request['Authorization'] = "Bearer key_#{name}_ruby"
  say(name, call_tipme(uri, request).code)
end
h = [${list(headers)}]
s = [${list(secrets)}]
say('verify', h.zip(s).map { |a, b| verify_tipme_signature(${str(BODY)}, a, b, ${NOW}) ? 1 : 0 }.join)
say('verify', 'nil passed') if verify_tipme_signature('x', nil, 's')
`,
      );
      const me = await run('ruby', ['-w', join(dir, 'me.rb')], { env });
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${await run('ruby', ['-w', join(dir, 'main.rb')], { env })}`;
    },
  },
  // Needs its libraries (reqwest, serde_json, uuid, hmac, sha2, hex) from crates.io, so ask for it.
  Rust: {
    here: () => rustHere() || hasImage(RUST_IMAGE),
    docker: () => !rustHere(),
    async run(s, { put, dir, env, docker }) {
      const helper = `
fn key(name: &str) { std::env::set_var("TIPME_SECRET_KEY", format!("key_{name}_rust")); }
fn say(name: &str, value: impl std::fmt::Display) { println!("{name}={value}"); }
fn why<T>(result: Result<T, Box<dyn std::error::Error>>) -> String {
    match result { Ok(_) => "none".into(), Err(e) => e.to_string().split(':').next().unwrap_or("").into() }
}
`;
      // Only what the samples tell a reader to add: reqwest leaves most features off.
      const features = new Set(
        Object.values(s).flatMap(
          (code) =>
            /cargo add reqwest --features (\S+)/.exec(code)?.[1].split(',') ??
            [],
        ),
      );
      put(
        'Cargo.toml',
        `[package]
name = "samples"
version = "0.0.0"
edition = "2021"
[dependencies]
reqwest = { version = "*", features = [${list([...features])}] }
serde_json = "1"
uuid = { version = "1", features = ["v4"] }
hmac = "0.12"
sha2 = "0.10"
hex = "0.4"
[lints.rust]
warnings = "deny"
dead_code = "allow"
`,
      );
      put('src/bin/me.rs', s.me);
      put(
        'src/bin/checkouts.rs',
        `${s.create}\n${s.read}\n${helper}
#[derive(Clone)]
struct Order { id: u32, idempotency_key: String, checkout_id: String, amount_kobo: String }
fn main() {
    let order = Order { id: 1042, idempotency_key: "order-1042-1".into(), checkout_id: "chk_1".into(), amount_kobo: "500000".into() };
    key("create"); say("create", create_checkout(&order).unwrap()["id"].as_str().unwrap());
    key("refused"); say("refused", why(create_checkout(&order)));
    key("paid"); say("paid", is_paid(&order).unwrap());
    say("otheramount", is_paid(&Order { amount_kobo: "1".into(), ..order.clone() }).unwrap());
    key("pending"); say("pending", is_paid(&order).unwrap());
    key("missing"); say("missing", is_paid(&order).unwrap());
}`,
      );
      put(
        'src/bin/retry.rs',
        `${s.retry}\n${helper}
struct Order { idempotency_key: Option<String> }
fn save_order(_: &Order) -> Result<(), Box<dyn Error>> { Ok(()) }
fn main() {
    key("retry");
    let made = make_checkout(&mut Order { idempotency_key: None }, &serde_json::json!({ "amount": "500000" }));
    say("retry", made.unwrap().status().as_u16());
}`,
      );
      put(
        'src/bin/tips.rs',
        `${s.tips}\n${helper}
fn main() {
    key("tips"); say("tips", all_tips().unwrap().len());
    key("refused"); say("tipsrefused", why(all_tips()));
}`,
      );
      put(
        'src/bin/limit.rs',
        `${s.limit}\n${helper}
fn main() {
    for name in ["limited", "open", "long"] {
        let request = reqwest::blocking::Client::new()
            .get("https://open.usetipme.xyz/v1/tips")
            .bearer_auth(format!("key_{name}_rust"));
        say(name, call_tipme(request, 3).unwrap().0.as_u16());
    }
}`,
      );
      put(
        'src/bin/verify.rs',
        `${s.verify}\n${helper}
fn main() {
    let headers = [${list(headers)}];
    let secrets = [${list(secrets)}];
    let all = headers.iter().zip(secrets);
    let out: String = all
        .map(|(h, s)| if verify_tipme_signature(${str(BODY)}.as_bytes(), h, s, ${NOW}) { '1' } else { '0' })
        .collect();
    say("verify", out);
}`,
      );
      const bin = (name) =>
        docker
          ? inDocker(
              RUST_IMAGE,
              dir,
              ['cargo', 'run', '--quiet', '--bin', name],
              // Kept in the folder, so only the first program waits for the libraries.
              {
                TIPME_SECRET_KEY: env.TIPME_SECRET_KEY,
                CARGO_HOME: '/w/.cargo',
              },
            )
          : run('cargo', ['run', '--quiet', '--bin', name], { cwd: dir, env });
      const me = await bin('me');
      let out = me.includes('"object":"account"') ? 'me=account\n' : me;
      for (const name of ['checkouts', 'retry', 'tips', 'limit', 'verify'])
        out += await bin(name);
      return out;
    },
  },
  Swift: {
    here: () => has('swiftc'),
    async run(s, { put, dir, env }) {
      const helper = `import Foundation
func key(_ name: String) { setenv("TIPME_SECRET_KEY", "key_\\(name)_swift", 1) }
func say(_ name: String, _ value: Any) { print("\\(name)=\\(value)") }
`;
      put('me/main.swift', s.me);
      put('a/helper.swift', helper);
      put('a/create.swift', `${s.create}\n${s.read}`);
      put('a/tips.swift', s.tips);
      put('a/limit.swift', s.limit);
      put('a/verify.swift', s.verify);
      put(
        'a/main.swift',
        `import Foundation
struct Order { let id: Int; let idempotencyKey, checkoutId: String; var amountKobo: String }
let order = Order(id: 1042, idempotencyKey: "order-1042-1", checkoutId: "chk_1", amountKobo: "500000")
var other = order
other.amountKobo = "1"
key("create"); say("create", try await createCheckout(order).id)
key("refused"); do { _ = try await createCheckout(order) } catch let e as Problem { say("refused", e.code) }
key("paid"); say("paid", try await isPaid(order))
say("otheramount", try await isPaid(other))
key("pending"); say("pending", try await isPaid(order))
key("missing"); say("missing", try await isPaid(order))
key("tips"); say("tips", try await allTips().count)
key("refused"); do { _ = try await allTips() } catch let e as Refused { say("tipsrefused", e.error.code) }
for name in ["limited", "open", "long"] {
    var request = URLRequest(url: URL(string: "https://open.usetipme.xyz/v1/tips")!)
    request.setValue("Bearer key_\\(name)_swift", forHTTPHeaderField: "Authorization")
    say(name, try await callTipMe(request).1.statusCode)
}
let h = [${list(headers)}], s = [${list(secrets)}]
let now = Date(timeIntervalSince1970: ${NOW})
say("verify", zip(h, s).map { verifyTipMeSignature(Data(${str(BODY)}.utf8), header: $0, secret: $1, now: now) ? "1" : "0" }.joined())
`,
      );
      put('b/helper.swift', helper);
      put('b/retry.swift', s.retry);
      put(
        'b/main.swift',
        `import Foundation
final class Order { var idempotencyKey: String? }
func saveOrder(_ order: Order) async throws {}
key("retry")
say("retry", try await makeCheckout(Order(), body: Data(#"{"amount":"500000"}"#.utf8)).1.statusCode)
`,
      );
      const build = async (part) => {
        const files = readdirSync(join(dir, part)).map((f) =>
          join(dir, part, f),
        );
        const flags = ['-swift-version', '5', '-warnings-as-errors'];
        await run('swiftc', [
          ...flags,
          '-o',
          join(dir, `${part}.out`),
          ...files,
        ]);
        return run(join(dir, `${part}.out`), [], { env });
      };
      const [me, a, b] = await Promise.all(['me', 'a', 'b'].map(build));
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${a}${b}`;
    },
  },
  Kotlin: {
    here: () =>
      has(KOTLINC, ['-version']) && Boolean(process.env.SAMPLES_JACKSON),
    async run(s, { put, dir, env }) {
      const jars = jackson();
      const mine = (code) =>
        code.replaceAll('System.getenv("TIPME_SECRET_KEY")', 'secret');
      const helper = `var secret = ""
fun key(name: String) { secret = "key_\${name}_kotlin" }
fun say(name: String, value: Any) = println("$name=$value")
fun why(run: () -> Any): String =
    try { run(); "none" } catch (e: IllegalStateException) { e.message!!.split(":")[0] }
`;
      put('me/me.kt', s.me);
      put('a/helper.kt', helper);
      put('a/create.kt', `${mine(s.create)}\n${s.read}`);
      put('a/tips.kt', mine(s.tips));
      put('a/limit.kt', s.limit);
      put('a/verify.kt', s.verify);
      put(
        'a/main.kt',
        `import java.net.URI
import java.net.http.HttpRequest
data class Order(val id: Int, val idempotencyKey: String, val checkoutId: String, val amountKobo: String)
fun main() {
    val order = Order(1042, "order-1042-1", "chk_1", "500000")
    key("create"); say("create", createCheckout(order)["id"].asText())
    key("refused"); say("refused", why { createCheckout(order) })
    key("paid"); say("paid", isPaid(order))
    say("otheramount", isPaid(order.copy(amountKobo = "1")))
    key("pending"); say("pending", isPaid(order))
    key("missing"); say("missing", isPaid(order))
    key("tips"); say("tips", allTips().size)
    key("refused"); say("tipsrefused", why { allTips() })
    for (name in listOf("limited", "open", "long")) {
        key(name)
        val request = HttpRequest.newBuilder(URI("https://open.usetipme.xyz/v1/tips"))
        say(name, callTipMe(client, request.header("Authorization", "Bearer $secret").build()).statusCode())
    }
    val h = listOf(${list(headers)})
    val s = listOf(${list(secrets)})
    val body = ${str(BODY)}.toByteArray()
    say("verify", h.zip(s).joinToString("") { (h, s) -> if (verifyTipMeSignature(body, h, s, ${NOW})) "1" else "0" })
    if (verifyTipMeSignature(body, null, "s")) say("verify", "null passed")
}
`,
      );
      put('b/helper.kt', helper);
      put('b/retry.kt', mine(s.retry));
      put(
        'b/main.kt',
        `class Order(var idempotencyKey: String? = null)
fun saveOrder(order: Order) { check(order.idempotencyKey != null) }
fun main() {
    key("retry")
    say("retry", makeCheckout(Order(), """{"amount":"500000"}""").statusCode())
}
`,
      );
      const build = async (part, main) => {
        const jar = join(dir, `${part}.jar`);
        await run(KOTLINC, [
          join(dir, part),
          '-Werror',
          '-include-runtime',
          '-cp',
          jars.join(':'),
          '-d',
          jar,
        ]);
        return run('java', ['-cp', [jar, ...jars].join(':'), main], { env });
      };
      const me = await build('me', 'MeKt');
      const a = await build('a', 'MainKt');
      const b = await build('b', 'MainKt');
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${a}${b}`;
    },
  },
  Dart: {
    here: () => has('dart'),
    async run(s, { put, dir, env }) {
      const mine = (code, order = 'order.dart') =>
        code
          .replaceAll("Platform.environment['TIPME_SECRET_KEY']", 'secret')
          .replace(/^(?=import )/m, `import '${order}';\n`);
      put(
        'pubspec.yaml',
        `name: samples
environment:
  sdk: ^3.0.0
dependencies:
  http: any
  crypto: any
  uuid: any
`,
      );
      put('bin/me.dart', s.me);
      put(
        'bin/order.dart',
        `var secret = '';
void key(String name) => secret = 'key_\${name}_dart';
void say(String name, Object? value) => print('$name=$value');
Future<String> why(Future<Object?> Function() run) async {
  try { await run(); return 'none'; } on StateError catch (e) { return e.message.split(':')[0]; }
}
class Order {
  Order(this.id, this.idempotencyKey, this.checkoutId, this.amountKobo);
  final int id;
  final String idempotencyKey, checkoutId, amountKobo;
}
`,
      );
      put(
        'bin/new_order.dart',
        `export 'order.dart' show secret;
class Order { String? idempotencyKey; }
Future<void> saveOrder(Order order) async {}
`,
      );
      put('bin/create.dart', `${mine(s.create)}\n${mine(s.read)}`);
      put('bin/tips.dart', mine(s.tips));
      put('bin/limit.dart', s.limit);
      put('bin/verify.dart', s.verify);
      put('bin/retry.dart', mine(s.retry, 'new_order.dart'));
      put(
        'bin/main.dart',
        `import 'dart:convert';
import 'package:http/http.dart' as http;
import 'create.dart'; import 'tips.dart'; import 'limit.dart' as limit; import 'verify.dart'; import 'order.dart';
import 'retry.dart' as retry; import 'new_order.dart' as fresh;
Future<void> main() async {
  final order = Order(1042, 'order-1042-1', 'chk_1', '500000');
  key('create'); say('create', (await createCheckout(order))['id']);
  key('refused'); say('refused', await why(() => createCheckout(order)));
  key('paid'); say('paid', await isPaid(order));
  say('otheramount', await isPaid(Order(1042, 'k', 'chk_1', '1')));
  key('pending'); say('pending', await isPaid(order));
  key('missing'); say('missing', await isPaid(order));
  key('retry'); say('retry', (await retry.makeCheckout(fresh.Order(), {'amount': '500000'})).statusCode);
  key('tips'); say('tips', (await allTips()).length);
  key('refused'); say('tipsrefused', await why(allTips));
  for (final name in ['limited', 'open', 'long']) {
    final url = Uri.parse('https://open.usetipme.xyz/v1/tips');
    say(name, (await limit.callTipMe(() => http.get(url, headers: {'Authorization': 'Bearer key_\${name}_dart'}))).statusCode);
  }
  final h = [${list(headers)}], s = [${list(secrets)}];
  final now = DateTime.fromMillisecondsSinceEpoch(${NOW}000);
  final body = utf8.encode(${str(BODY)});
  say('verify', [for (var i = 0; i < h.length; i++) verifyTipMeSignature(body, h[i], s[i], now: now) ? 1 : 0].join());
  if (verifyTipMeSignature(body, null, 's')) say('verify', 'null passed');
}
`,
      );
      // Only packages this computer already has: nothing is downloaded.
      await run('dart', ['pub', 'get', '--offline'], { cwd: dir, env });
      await run('dart', ['analyze', '--no-fatal-warnings', 'bin'], {
        cwd: dir,
      });
      const [me, main] = await Promise.all(
        ['me', 'main'].map((name) =>
          run('dart', ['run', `bin/${name}.dart`], { cwd: dir, env }),
        ),
      );
      return `${me.includes('"object":"account"') ? 'me=account' : me}\n${main}`;
    },
  },
};

const asked = process.argv.slice(2).map((name) => name.toLowerCase());
const chosen = Object.entries(LANGUAGES).filter(
  ([name]) => !asked.length || asked.includes(name.toLowerCase()),
);
assert.ok(chosen.length, `no such language: ${asked.join(', ')}`);

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const folder = mkdtempSync(join(tmpdir(), 'tipme-docs-samples-'));
let failed = 0;

const check = async ([name, language]) => {
  if (!language.here()) {
    failed += 1;
    console.log(`SKIPPED ${name}: not installed here`);
    return;
  }
  const dir = join(folder, name.replace('#', 'sharp'));
  const docker = Boolean(language.docker?.());
  const host = docker ? 'host.docker.internal' : '127.0.0.1';
  // The one change made to a sample: it calls the pretend API, which has no TLS.
  const here = (code) =>
    code
      .replaceAll('https://open.usetipme.xyz', `http://${host}:${port}`)
      .replaceAll('use_ssl: true', 'use_ssl: false')
      .replaceAll(
        "Uri.https('open.usetipme.xyz'",
        `Uri.http('${host}:${port}'`,
      );
  const put = (file, code) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), here(code));
  };
  mkdirSync(dir, { recursive: true });
  const id = name.toLowerCase().replace('#', 'sharp');
  try {
    const out = await language.run(samplesOf(name), {
      put,
      dir,
      docker,
      env: { ...process.env, TIPME_SECRET_KEY: `key_me_${id}` },
    });
    const got = Object.fromEntries(
      out
        .trim()
        .split('\n')
        .filter((line) => line.includes('='))
        .map((line) => [
          line.slice(0, line.indexOf('=')),
          line.slice(line.indexOf('=') + 1).trim(),
        ]),
    );
    const wanted = { me: 'account', ...WANTED };
    for (const skip of language.skip ?? []) delete wanted[skip];
    assert.deepEqual(got, wanted);
    console.log(`ok      ${name}: ${Object.keys(wanted).length} checks`);
  } catch (error) {
    failed += 1;
    console.log(`FAILED  ${name}\n${error.message.slice(0, 3000)}`);
  }
};
await Promise.all(chosen.map(check));
for (const fault of faults) console.log(`FAILED  ${fault}`);
server.close();
rmSync(folder, { recursive: true, force: true });
process.exitCode = failed || faults.length ? 1 : 0;
