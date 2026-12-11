import { execFileSync } from 'node:child_process';

export type Config = { ok: true; key: string; baseUrl: string } | { ok: false; problem: string };

const SEE_README = 'See the README section "Owner setup" in packages/agent-mcp.';

/**
 * The key comes from the macOS Keychain, the base URL from AGENT_API_BASE_URL.
 * Neither is committed anywhere. A missing piece is returned, not thrown, so the
 * server still starts and every tool can say what is missing.
 */
export function loadConfig(): Config {
  const baseUrl = process.env.AGENT_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return { ok: false, problem: `AGENT_API_BASE_URL is not set. ${SEE_README}` };
  }

  let key = '';
  try {
    key = execFileSync('security', ['find-generic-password', '-s', 'propertypro-agent-api', '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    key = '';
  }
  if (!key) {
    return {
      ok: false,
      problem: `No Keychain item named propertypro-agent-api was found. ${SEE_README}`,
    };
  }
  return { ok: true, key, baseUrl };
}
