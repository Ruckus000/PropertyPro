import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execFileSyncMock } = vi.hoisted(() => ({ execFileSyncMock: vi.fn() }));
vi.mock('node:child_process', () => ({ execFileSync: execFileSyncMock }));

const KEY = '0123456789abcdef'.repeat(4);

/**
 * The key is cached for the life of the process (module state), so each test
 * gets a fresh module: a fresh process, as far as the cache is concerned.
 */
async function freshLoadConfig() {
  vi.resetModules();
  return (await import('../config')).loadConfig;
}

function timedOut(): Error {
  return Object.assign(new Error('spawnSync security ETIMEDOUT'), { code: 'ETIMEDOUT' });
}

describe('loadConfig', () => {
  beforeEach(() => {
    execFileSyncMock.mockReset();
    delete process.env.AGENT_API_BASE_URL;
  });

  it('reads the key from the Keychain, with a timeout, and the base URL from the environment', async () => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test/';
    const result = loadConfig();
    expect(result).toEqual({ ok: true, key: KEY, baseUrl: 'https://admin.example.test' });
    expect(execFileSyncMock).toHaveBeenCalledWith(
      'security',
      ['find-generic-password', '-s', 'propertypro-agent-api', '-w'],
      expect.objectContaining({ encoding: 'utf8', timeout: 10_000 }),
    );
  });

  it('reads the Keychain once per process, so a Keychain prompt appears once per MCP start', async () => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    for (let i = 0; i < 3; i += 1) expect(loadConfig()).toMatchObject({ ok: true, key: KEY });
    expect(execFileSyncMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed read: a Keychain fixed later works without a restart', async () => {
    const loadConfig = await freshLoadConfig();
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    execFileSyncMock.mockImplementationOnce(() => {
      throw new Error('could not be found');
    });
    expect(loadConfig().ok).toBe(false);
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    expect(loadConfig()).toMatchObject({ ok: true, key: KEY });
    expect(execFileSyncMock).toHaveBeenCalledTimes(2);
  });

  it('names the missing Keychain item and the README section', async () => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockImplementation(() => {
      throw new Error('could not be found');
    });
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem).toContain('propertypro-agent-api');
      expect(result.problem).toContain('README');
    }
  });

  it('says a timed-out Keychain read timed out, and does not cache it', async () => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockImplementationOnce(() => {
      throw timedOut();
    });
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toMatch(/timed out/);
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    expect(loadConfig().ok).toBe(true);
  });

  it.each([
    ['the README placeholder', '<key>'],
    ['a short word', 'test'],
    ['63 hex characters', KEY.slice(1)],
    ['uppercase hex', KEY.toUpperCase()],
  ])('treats a stored key that is %s as a setup problem and never returns it', async (_name, stored) => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockReturnValue(`${stored}\n`);
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test';
    const result = loadConfig();
    expect(result).toEqual({
      ok: false,
      problem:
        'The stored key is not a 64-character hex key; see the README section "Owner setup" in packages/agent-mcp.',
    });
    expect(JSON.stringify(result)).not.toContain(stored);
  });

  it('names the missing AGENT_API_BASE_URL and the README section', async () => {
    const loadConfig = await freshLoadConfig();
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    const result = loadConfig();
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
    execFileSyncMock.mockReturnValue(`${KEY}\n`);
    process.env.AGENT_API_BASE_URL = url;
    const result = loadConfig();
    expect(result.ok).toBe(accepted);
    if (!result.ok) {
      expect(result.problem).toContain('AGENT_API_BASE_URL must be an https:// URL');
      // Refused before the Keychain is read, so the key is never in hand.
      expect(execFileSyncMock).not.toHaveBeenCalled();
    }
  });
});
