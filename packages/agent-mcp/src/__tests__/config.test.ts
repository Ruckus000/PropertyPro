import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execFileSyncMock } = vi.hoisted(() => ({ execFileSyncMock: vi.fn() }));
vi.mock('node:child_process', () => ({ execFileSync: execFileSyncMock }));

import { loadConfig } from '../config';

describe('loadConfig', () => {
  beforeEach(() => {
    execFileSyncMock.mockReset();
    delete process.env.AGENT_API_BASE_URL;
  });

  it('reads the key from the Keychain and the base URL from the environment', () => {
    execFileSyncMock.mockReturnValue('the-key\n');
    process.env.AGENT_API_BASE_URL = 'https://admin.example.test/';
    const result = loadConfig();
    expect(result).toEqual({ ok: true, key: 'the-key', baseUrl: 'https://admin.example.test' });
    expect(execFileSyncMock).toHaveBeenCalledWith(
      'security',
      ['find-generic-password', '-s', 'propertypro-agent-api', '-w'],
      expect.objectContaining({ encoding: 'utf8' }),
    );
  });

  it('names the missing Keychain item and the README section', () => {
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

  it('names the missing AGENT_API_BASE_URL and the README section', () => {
    execFileSyncMock.mockReturnValue('the-key\n');
    const result = loadConfig();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem).toContain('AGENT_API_BASE_URL');
      expect(result.problem).toContain('README');
    }
  });
});
