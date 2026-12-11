import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `execFileMock` stands in for `promisify(execFile)`: the real `execFile`
 * carries a custom promisify that resolves `{ stdout, stderr }`, and this mock
 * is installed under the same symbol, so the code under test promisifies it
 * exactly as it would the real one. Only the async `execFile` is provided: a
 * synchronous read would block the stdio server while a Keychain prompt waits.
 */
const { execFileMock } = vi.hoisted(() => ({ execFileMock: vi.fn() }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  const execFile = Object.assign(() => {
    throw new Error('call execFile through promisify');
  }, { [promisify.custom]: execFileMock });
  return { execFile };
});

const KEY = '0123456789abcdef'.repeat(4);

/**
 * The key is cached for the life of the process (module state), so each test
 * gets a fresh module: a fresh process, as far as the cache is concerned.
 */
async function freshLoadConfig() {
  vi.resetModules();
  return (await import('../config')).loadConfig;
}

/** What a promisified `execFile` rejects with when its `timeout` kills the child. */
function timedOut(): Error {
  return Object.assign(new Error('Command failed: security find-generic-password'), {
    code: null,
    killed: true,
    signal: 'SIGTERM',
  });
}

function stored(value: string) {
  return { stdout: `${value}\n`, stderr: '' };
}

describe('loadConfig', () => {
  beforeEach(() => {
    execFileMock.mockReset();
    delete process.env.AGENT_API_BASE_URL;
  });

  it('reads the key from the Keychain, with a two-minute timeout, and the base URL from the environment', async () => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockResolvedValue(stored(KEY));
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test/';
    const result = await loadConfig();
    expect(result).toEqual({ ok: true, key: KEY, baseUrl: 'https://admin.example.test' });
    expect(execFileMock).toHaveBeenCalledWith(
      'security',
      ['find-generic-password', '-s', 'propertypro-agent-api', '-w'],
      expect.objectContaining({ encoding: 'utf8', timeout: 120_000 }),
    );
  });

  it('reads the Keychain once per process, so a Keychain prompt appears once per MCP start', async () => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockResolvedValue(stored(KEY));
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    for (let i = 0; i < 3; i += 1) expect(await loadConfig()).toMatchObject({ ok: true, key: KEY });
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it('shares one Keychain read between tool calls made while its prompt is open', async () => {
    const loadConfig = await freshLoadConfig();
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    let answer: (value: unknown) => void = () => {};
    execFileMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const first = loadConfig();
    const second = loadConfig();
    answer(stored(KEY));
    expect(await first).toMatchObject({ ok: true, key: KEY });
    expect(await second).toMatchObject({ ok: true, key: KEY });
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it('does not block while a Keychain prompt waits: other work runs before the read finishes', async () => {
    const loadConfig = await freshLoadConfig();
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    let answer: (value: unknown) => void = () => {};
    execFileMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let settled = false;
    const pending = loadConfig().then((r) => {
      settled = true;
      return r;
    });
    let timerRan = false;
    await new Promise<void>((resolve) =>
      setTimeout(() => {
        timerRan = true;
        resolve();
      }, 0),
    );
    expect(timerRan).toBe(true);
    expect(settled).toBe(false);
    answer(stored(KEY));
    expect(await pending).toMatchObject({ ok: true, key: KEY });
  });

  it('does not cache a failed read: a Keychain fixed later works without a restart', async () => {
    const loadConfig = await freshLoadConfig();
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    execFileMock.mockRejectedValueOnce(new Error('could not be found'));
    expect((await loadConfig()).ok).toBe(false);
    execFileMock.mockResolvedValue(stored(KEY));
    expect(await loadConfig()).toMatchObject({ ok: true, key: KEY });
    expect(execFileMock).toHaveBeenCalledTimes(2);
  });

  it('names the missing Keychain item and the README section', async () => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockRejectedValue(new Error('could not be found'));
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = await loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem).toContain('propertypro-agent-api');
      expect(result.problem).toContain('README');
    }
  });

  it('says a timed-out Keychain read timed out, and does not cache it', async () => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockRejectedValueOnce(timedOut());
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = await loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem).toBe(
        'Reading the key from the Keychain timed out after 2 minutes. A Keychain prompt may be waiting: call the tool again and answer it with Allow.',
      );
    }
    execFileMock.mockResolvedValue(stored(KEY));
    expect((await loadConfig()).ok).toBe(true);
  });

  it.each([
    ['the README placeholder', '<key>'],
    ['a short word', 'test'],
    ['63 hex characters', KEY.slice(1)],
    ['uppercase hex', KEY.toUpperCase()],
  ])('treats a stored key that is %s as a setup problem and never returns it', async (_name, value) => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockResolvedValue(stored(value));
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = await loadConfig();
    expect(result).toEqual({
      ok: false,
      problem:
        'The stored key is not a 64-character hex key; see the README section "Owner setup" in packages/agent-mcp.',
    });
    expect(JSON.stringify(result)).not.toContain(value);
  });

  it('names the missing AGENT_API_BASE_URL and the README section', async () => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockResolvedValue(stored(KEY));
    const result = await loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem).toContain('AGENT_API_BASE_URL');
      expect(result.problem).toContain('README');
    }
  });

  it.each([
    ['https on any host', 'https://admin.example.test', true],
    ['http on localhost', 'http://localhost:3001', true],
    ['http on 127.0.0.1', 'http://127.0.0.1:3001/', true],
    ['http on a real host', 'http://admin.example.test', false],
    ['http on a host that only starts with localhost', 'http://localhost.example.test', false],
    ['another scheme', 'ftp://admin.example.test', false],
    ['not a URL', 'admin.example.test', false],
  ])('AGENT_API_BASE_URL with %s (%s) is accepted: %s', async (_name, url, accepted) => {
    const loadConfig = await freshLoadConfig();
    execFileMock.mockResolvedValue(stored(KEY));
    process.env.AGENT_API_BASE_URL = url;
    const result = await loadConfig();
    expect(result.ok).toBe(accepted);
    if (!result.ok) {
      expect(result.problem).toContain('AGENT_API_BASE_URL must be an https:// URL');
      // Refused before the Keychain is read, so the key is never in hand.
      expect(execFileMock).not.toHaveBeenCalled();
    }
  });
});
