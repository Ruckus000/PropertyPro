import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * Async, so the stdio server keeps answering while a Keychain prompt waits for
 * the owner; a synchronous read would freeze the whole MCP for that long.
 */
const execFileAsync = promisify(execFile);

export type Config = { ok: true; key: string; baseUrl: string } | { ok: false; problem: string };

const SEE_README = 'See the README section "Owner setup" in packages/agent-mcp.';

/** What `openssl rand -hex 32` produces, and the only shape the server accepts. */
const KEY_FORMAT = /^[0-9a-f]{64}$/;

/**
 * A locked keychain or an unanswered prompt must not hang a tool call forever,
 * but the owner needs time to see the prompt and answer it: two minutes.
 */
const KEYCHAIN_TIMEOUT_MS = 120_000;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * The key, once read successfully, for the life of this process. The README
 * stores the item so that every read prompts; caching makes that one prompt
 * per MCP start rather than one per tool call. A failed read is not cached, so
 * a Keychain fixed after start works without a restart.
 */
let cachedKey: string | null = null;

/**
 * The read in progress, if any. Tool calls made while its prompt is open wait
 * for that one read instead of each raising a prompt of their own. Cleared
 * when it settles, so a failure is never reused.
 */
let pendingRead: Promise<KeyRead> | null = null;

/** https only, except plain http to this machine (a local admin dev server). */
function checkBaseUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol === 'https:') return raw;
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return raw;
  return null;
}

type KeyRead = { ok: true; key: string } | { ok: false; problem: string };

function readKey(): Promise<KeyRead> {
  if (cachedKey) return Promise.resolve({ ok: true, key: cachedKey });
  pendingRead ??= readKeychain().finally(() => {
    pendingRead = null;
  });
  return pendingRead;
}

async function readKeychain(): Promise<KeyRead> {
  let key = '';
  try {
    const { stdout } = await execFileAsync(
      'security',
      ['find-generic-password', '-s', 'propertypro-agent-api', '-w'],
      { encoding: 'utf8', timeout: KEYCHAIN_TIMEOUT_MS },
    );
    key = stdout.trim();
  } catch (err) {
    // execFile's `timeout` kills the child, and the rejection says so.
    if ((err as { killed?: unknown }).killed === true) {
      return {
        ok: false,
        problem:
          'Reading the key from the Keychain timed out after 2 minutes. A Keychain prompt may be waiting: call the tool again and answer it with Allow.',
      };
    }
    key = '';
  }
  if (!key) {
    return { ok: false, problem: `No Keychain item named propertypro-agent-api was found. ${SEE_README}` };
  }
  // Never sent: the server would refuse it anyway, and a placeholder that
  // "works" is the failure this check exists for.
  if (!KEY_FORMAT.test(key)) {
    return {
      ok: false,
      problem:
        'The stored key is not a 64-character hex key; see the README section "Owner setup" in packages/agent-mcp.',
    };
  }
  cachedKey = key;
  return { ok: true, key };
}

/**
 * The key comes from the macOS Keychain, the base URL from AGENT_API_BASE_URL.
 * Neither is committed anywhere. A missing or wrong piece is returned, not
 * thrown, so the server still starts and every tool can say what is wrong.
 * The base URL is checked first, so a bad one never has the key read for it.
 */
export async function loadConfig(): Promise<Config> {
  const raw = process.env.AGENT_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (!raw) {
    return { ok: false, problem: `AGENT_API_BASE_URL is not set. ${SEE_README}` };
  }
  const baseUrl = checkBaseUrl(raw);
  if (!baseUrl) {
    return {
      ok: false,
      problem: `AGENT_API_BASE_URL must be an https:// URL (plain http:// only for localhost or 127.0.0.1), so the key is never sent in cleartext. ${SEE_README}`,
    };
  }

  const key = await readKey();
  if (!key.ok) return key;
  return { ok: true, key: key.key, baseUrl };
}
