import type { Config } from './config';

export interface ToolResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

type Ready = Extract<Config, { ok: true }>;

function text(value: unknown, isError: boolean): ToolResult {
  const out: ToolResult = {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  };
  if (isError) out.isError = true;
  return out;
}

/** Calls the agent API. A non-2xx answer comes back as a tool error carrying the route's message. */
export async function callAgentApi(
  config: Ready,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<ToolResult> {
  const headers: Record<string, string> = { Authorization: `Bearer ${config.key}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // The underlying error text is dropped on purpose: nothing from the request is echoed back.
    return text('The agent API could not be reached. Check AGENT_API_BASE_URL and the network.', true);
  }

  const raw = await res.text();
  let parsed: unknown = raw;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    // keep the raw text
  }

  if (!res.ok) {
    const message =
      (parsed as { error?: { message?: unknown } } | null)?.error?.message;
    return text(
      typeof message === 'string' ? `${res.status}: ${message}` : `${res.status}: ${JSON.stringify(parsed)}`,
      true,
    );
  }
  return text(parsed, false);
}

export { text as textResult };
