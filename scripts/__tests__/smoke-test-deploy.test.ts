/**
 * Until 2026-12-01 deploy.yml's smoke tests could not fail: they followed redirects
 * on the generated deployment URL and landed on a login page that answers 200 for
 * every path. Each case below is something that used to pass. The server is real,
 * so redirects, statuses and bodies go through the same fetch production uses.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBuildId, smokeTestDeploy } from '../smoke-test-deploy';

const BUILD = 'newBuild-1_x';
const MANIFEST = `/_next/static/${BUILD}/_buildManifest.js`;

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const text =
  (status: number, body = ''): Handler =>
  (_req, res) =>
    void res.writeHead(status).end(body);
const redirect =
  (location: string): Handler =>
  (_req, res) =>
    void res.writeHead(307, { location }).end();

let routes: Record<string, Handler>;
let requested: string[];
let server: Server;
let origin: string;
let tmp: string;
let nextDir: string;
let output: string[];

const writeBuild = (id: string) => {
  mkdirSync(join(nextDir, 'static', id), { recursive: true });
  writeFileSync(join(nextDir, 'static', id, '_buildManifest.js'), '');
};

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'smoke-test-deploy-'));
  nextDir = join(tmp, '_next');
  mkdirSync(join(nextDir, 'static', 'chunks'), { recursive: true });
  writeBuild(BUILD);

  routes = {
    [MANIFEST]: text(200),
    '/api/health': text(200, JSON.stringify({ status: 'ok', app: 'web' })),
    '/auth/login': text(200, '<html></html>'),
    // Where a followed redirect would land: 200, as the real login page answers.
    '/elsewhere': text(200, JSON.stringify({ app: 'web' })),
  };
  requested = [];
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    requested.push(path);
    (routes[path] ?? text(404))(req, res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  output = [];
  vi.spyOn(console, 'log').mockImplementation((line) => void output.push(String(line)));
});

afterEach(async () => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(tmp, { recursive: true, force: true });
});

const run = (over: Partial<Parameters<typeof smokeTestDeploy>[0]> = {}) =>
  smokeTestDeploy({
    origin,
    app: 'web',
    nextDir,
    pages: ['/auth/login'],
    deadlineMs: 0, // one attempt, unless a case asks for more
    delayMs: 5,
    requestTimeoutMs: 2_000,
    ...over,
  });

const said = () => output.join('\n');

describe('smokeTestDeploy', () => {
  it('passes when the domain serves this build, the right app and the page', async () => {
    expect(await run()).toBe(0);
    expect(requested).toEqual([MANIFEST, '/api/health', '/auth/login']);
  });

  it('passes with no page to check (admin)', async () => {
    routes['/api/health'] = text(200, '{"app":"admin"}');
    expect(await run({ app: 'admin', pages: [] })).toBe(0);
  });

  it('fails while the domain still serves an older deployment, though it is healthy', async () => {
    delete routes[MANIFEST];
    routes['/_next/static/oldBuild/_buildManifest.js'] = text(200);
    expect(await run()).toBe(1);
    expect(said()).toContain(`${MANIFEST} answered 404`);
    expect(said()).toContain('older or a newer deployment');
  });

  it.each(['/api/health', '/auth/login'])('fails when %s is a 404', async (path) => {
    delete routes[path];
    expect(await run()).toBe(1);
    expect(said()).toContain(`${path} answered 404`);
  });

  it.each([MANIFEST, '/api/health', '/auth/login'])(
    'fails when %s redirects to the Vercel login page, and does not follow it',
    async (path) => {
      routes[path] = redirect('https://vercel.com/sso-api?url=x&nonce=secret-nonce');
      expect(await run()).toBe(1);
      expect(said()).toContain(`${path} redirected to https://vercel.com.`);
      expect(said()).not.toContain('secret-nonce');
    },
  );

  it.each([MANIFEST, '/api/health', '/auth/login'])(
    'does not follow a redirect on %s to a page that would have passed',
    async (path) => {
      routes[path] = redirect('/elsewhere');
      expect(await run()).toBe(1);
      expect(requested).not.toContain('/elsewhere');
    },
  );

  it("fails on the other app's health body", async () => {
    routes['/api/health'] = text(200, '{"status":"ok","app":"admin"}');
    expect(await run()).toBe(1);
    expect(said()).toContain('/api/health is not the web app');
  });

  it.each([
    ['an HTML page', '<html>Log in</html>'],
    ['no body', ''],
    ['JSON null', 'null'],
    ['no app', '{"status":"ok"}'],
  ])('fails on a health body that is %s', async (_name, body) => {
    routes['/api/health'] = text(200, body);
    expect(await run()).toBe(1);
    expect(said()).toContain('/api/health is not the web app');
  });

  it('fails on a 500 from the page', async () => {
    routes['/auth/login'] = text(500);
    expect(await run()).toBe(1);
    expect(said()).toContain('/auth/login answered 500');
  });

  it('retries a slow but healthy deploy until it passes', async () => {
    let calls = 0;
    routes[MANIFEST] = (req, res) => text(++calls < 4 ? 404 : 200)(req, res);
    expect(await run({ deadlineMs: 5_000 })).toBe(0);
    expect(calls).toBe(4);
  });

  it('retries after a request that never answers', async () => {
    let calls = 0;
    routes['/auth/login'] = (req, res) => {
      if (++calls > 1) text(200)(req, res);
    };
    expect(await run({ deadlineMs: 5_000, requestTimeoutMs: 100 })).toBe(0);
    expect(said()).toContain('/auth/login did not answer');
  });

  it('retries after a response that stalls part-way through its body', async () => {
    let calls = 0;
    routes['/auth/login'] = (req, res) => {
      if (++calls > 1) text(200)(req, res);
      else res.writeHead(200).write('<html>');
    };
    expect(await run({ deadlineMs: 5_000, requestTimeoutMs: 100 })).toBe(0);
    expect(calls).toBe(2);
  });

  it('stops retrying at the deadline', async () => {
    delete routes[MANIFEST];
    const started = Date.now();
    expect(await run({ deadlineMs: 100 })).toBe(1);
    expect(requested.length).toBeGreaterThan(1);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('asks for a fresh copy each time, so a cached 404 cannot outlive the old deployment', async () => {
    const seen: string[] = [];
    routes[MANIFEST] = (req, res) => {
      seen.push(req.url!);
      text(404)(req, res);
    };
    await run({ deadlineMs: 50 });
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('refuses (2) rather than passes when there is no build to compare with', async () => {
    rmSync(join(nextDir, 'static', BUILD), { recursive: true });
    expect(await run()).toBe(2);
    expect(requested).toEqual([]);
  });

  it('refuses (2) when the build output is ambiguous', async () => {
    writeBuild('anotherBuild');
    expect(await run()).toBe(2);
  });

  it('refuses (2) when the build output is missing', async () => {
    expect(await run({ nextDir: join(tmp, 'nope') })).toBe(2);
  });

  it.each([{ origin: '' }, { origin: 'not a url' }, { app: '' }])('refuses (2) on %o', async (over) => {
    expect(await run(over)).toBe(2);
    expect(requested).toEqual([]);
  });
});

describe('run as the workflow runs it', () => {
  // Async, so this process can serve the requests meanwhile.
  const cli = (...args: string[]) =>
    new Promise<number | null>((done) => {
      const script = join(__dirname, '..', 'smoke-test-deploy.ts');
      spawn('pnpm', ['exec', 'tsx', script, ...args], { stdio: 'ignore' }).on('close', done);
    });

  it('exits 0 for a live deployment, having really asked', async () => {
    expect(await cli(origin, 'web', nextDir, '/auth/login')).toBe(0);
    expect(requested).toEqual([MANIFEST, '/api/health', '/auth/login']);
  });

  it('exits 2 when it could not check', async () => {
    expect(await cli(origin, 'web', join(tmp, 'nope'))).toBe(2);
  });
});

describe('readBuildId', () => {
  it('is the one directory holding a build manifest', () => {
    expect(readBuildId(nextDir)).toBe(BUILD);
  });
});

describe('deploy.yml runs it', () => {
  const workflow = readFileSync(join(__dirname, '..', '..', '.github', 'workflows', 'deploy.yml'), 'utf8');
  const jobText = (name: string) => {
    const rest = workflow.split(new RegExp(`^  ${name}:$`, 'm'))[1];
    if (rest === undefined) throw new Error(`deploy.yml has no job "${name}"`);
    return rest.split(/^ {2}[a-z][a-z-]*:$/m)[0]!;
  };
  const steps = (job: string) => jobText(job).split(/^ {6}- name: /m).slice(1);

  it.each([
    [
      'deploy-production',
      'pnpm exec tsx scripts/smoke-test-deploy.ts https://www.getpropertypro.com web .vercel/output/static/_next /auth/login',
    ],
    [
      'deploy-admin',
      'pnpm exec tsx scripts/smoke-test-deploy.ts https://admin.getpropertypro.com admin .vercel/output/static/_next',
    ],
  ])('%s ends with it, after the deploy, and nothing can excuse its failure', (job, command) => {
    const all = steps(job);
    const last = all.at(-1)!;
    expect(last.startsWith('Smoke test\n')).toBe(true);
    expect(all.at(-2)!.startsWith('Deploy to production\n')).toBe(true);
    expect(/^ {8}run: (.*)$/m.exec(last)?.[1]).toBe(command);
    expect(last).not.toMatch(/continue-on-error|^ {8}if:/m);
  });

  it('uses no protection bypass: the public domains need none', () => {
    expect(workflow).not.toMatch(/bypass_secret|protection-bypass/i);
  });
});
