/**
 * Unit tests for ProvisioningProgress's failure tolerance.
 *
 * The poll used to answer every non-OK response with `if (!res.ok) return;`, so
 * a 429 or a 500 was indistinguishable from "still provisioning" and the user
 * watched a progress bar that could never advance. Its sibling — the signup
 * verification poll — carried the same line and produced exactly that on
 * 2026-09-11, which is how this one was found.
 *
 * This poll cannot simply be deleted the way that one was: it tracks an async
 * server process through staged progress and ends on the live screen. There is
 * no link for the user to click instead. So it tolerates two
 * consecutive failures and surfaces the existing `delayed` state on the third.
 *
 * The "keeps polling after 2" case is the control: it proves the counter is
 * discriminating rather than surfacing on the first blip.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';

// The router object MUST be referentially stable across renders. The real
// `useRouter` is; a mock returning a fresh object each call gives
// `handleSignedOut` a new identity every render, which cascades
// into `poll` -> `startPolling` -> the mount effect re-running, and each re-run
// fires an extra immediate poll. That is a property of the mock, not of the
// component, and it silently inflates every call count asserted below.
const { routerMock } = vi.hoisted(() => ({
  routerMock: { push: vi.fn(), refresh: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
}));

// The founder is already signed in, so the auth client must never be needed.
const { createBrowserClientMock } = vi.hoisted(() => ({ createBrowserClientMock: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserClient: createBrowserClientMock }));

import { portalUrl } from '../../src/components/signup/front-porch/front-porch-data';
import { ProvisioningProgress } from '../../src/components/signup/provisioning-progress';

const fetchMock = vi.fn();

/** A non-OK response — the shape the poll used to swallow. */
function failure(status: number) {
  return { ok: false, status, json: async () => ({}) };
}

/** A normal in-progress response. */
function provisioning() {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data: { status: 'provisioning', step: 'community_created' } }),
  };
}

/** Advance one poll interval and flush the async handler it starts. */
async function tick() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
}

const DELAYED_TEXT = /still being set up/i;

beforeEach(() => {
  createBrowserClientMock.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  cleanup();
});

describe('ProvisioningProgress — failure tolerance', () => {
  it('keeps polling after 2 consecutive failures', async () => {
    fetchMock.mockResolvedValue(failure(500));

    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    // Mount fires the first poll immediately.
    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(DELAYED_TEXT)).toBeNull();
  });

  it('surfaces the delayed state after 3 consecutive failures', async () => {
    fetchMock.mockResolvedValue(failure(429));

    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    await tick();
    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByText(DELAYED_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /check again/i })).toBeInTheDocument();
  });

  it('a successful poll between failures resets the counter', async () => {
    // Indexed rather than chained `mockResolvedValueOnce` so an unexpected extra
    // call cannot silently shift the sequence and change what is being tested.
    const sequence = [failure(500), failure(500), provisioning(), failure(500), failure(500)];
    fetchMock.mockImplementation(() => {
      const next = sequence[fetchMock.mock.calls.length - 1];
      return Promise.resolve(next ?? provisioning());
    });

    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    await tick();
    await tick();
    await tick();
    await tick();

    // Five polls, four of them failures — but never three in a row.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(screen.queryByText(DELAYED_TEXT)).toBeNull();
  });
});

describe('ProvisioningProgress — session', () => {
  // The poll answers only the signed-in founder. A 401 means the session ended
  // mid-flow; without a navigation the user would sit on a stalled progress bar.
  it('sends a signed-out founder to sign in, and stops polling', async () => {
    routerMock.push.mockClear();
    fetchMock.mockResolvedValue(failure(401));

    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });

    await vi.waitFor(() =>
      expect(routerMock.push).toHaveBeenCalledWith('/auth/login?message=portal-ready'),
    );
    const calls = fetchMock.mock.calls.length;
    await tick();
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

describe('ProvisioningProgress — live', () => {
  it('shows the live screen, and leaves for the dashboard only when asked', async () => {
    routerMock.push.mockClear();
    window.localStorage.setItem(
      'pp.signup.draft.v1',
      JSON.stringify({ communityName: 'Bayview Towers', submittedSlug: 'bayview-towers', signupRequestId: 'sr-1' }),
    );
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: 'completed', step: 'completed', communityId: 7 } }),
    });

    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });

    // Fake timers are on in this file: vi.waitFor, not findBy*.
    await vi.waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Bayview Towers is live.' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: /visit your portal/i })).toHaveAttribute(
      'href',
      'https://bayview-towers.getpropertypro.com/',
    );
    expect(routerMock.push).not.toHaveBeenCalled();
    // The answers are no longer needed once the community exists.
    expect(window.localStorage.getItem('pp.signup.draft.v1')).toBeNull();

    await act(async () => {
      screen.getByRole('button', { name: /go to your dashboard/i }).click();
    });
    expect(routerMock.push).toHaveBeenCalledWith('/dashboard?communityId=7');
    // No login step: the poll no longer hands out a token to sign in with.
    expect(createBrowserClientMock).not.toHaveBeenCalled();
  });

  it('stops claiming activity once polling has stopped (delayed)', async () => {
    fetchMock.mockResolvedValue(failure(500));
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    await tick();
    await tick();
    expect(screen.getByText(DELAYED_TEXT)).toBeInTheDocument();
    // The single status line is empty; the notice itself is the alert.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(/^$/);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText('Setting up your portal')).toBeNull();
    // Six minutes in, "usually takes just a few seconds" would be untrue.
    expect(screen.queryByText('This usually takes just a few seconds.')).toBeNull();
  });

  it('ignores a draft left on this device by a different signup', async () => {
    window.localStorage.setItem(
      'pp.signup.draft.v1',
      JSON.stringify({ communityName: 'Someone Else HOA', submittedSlug: 'someone-else', signupRequestId: 'sr-other' }),
    );
    fetchMock.mockResolvedValue(provisioning());
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    expect(screen.queryByText(/someone else hoa/i)).toBeNull();
  });
});

describe('ProvisioningProgress — auth frame', () => {
  async function renderSettingUp() {
    fetchMock.mockResolvedValue(provisioning());
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
  }
  async function renderDelayed() {
    fetchMock.mockResolvedValue(failure(500));
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    await tick();
    await tick();
  }
  async function renderFailed() {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: 'failed', step: 'community_created' } }),
    });
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
  }
  async function renderLive() {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: 'completed', step: 'completed', communityId: 7 } }),
    });
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
  }

  it('shows each stage as a row with its status word', async () => {
    await renderSettingUp();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Creating your portal');
    expect(rows[0]).toHaveTextContent('In progress');
    expect(rows[1]).toHaveTextContent('Not started');
    expect(rows[2]).toHaveTextContent('Not started');
    expect(screen.getByRole('status')).toHaveTextContent('Creating your portal: in progress.');
  });

  it('marks finished stages Done', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: 'provisioning', step: 'preferences_set' } }),
    });
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Done');
    expect(rows[1]).toHaveTextContent('In progress');
    expect(rows[2]).toHaveTextContent('Not started');
  });

  it('delayed: the stage the server last reported reads Waiting, not Not started', async () => {
    const seq = [
      { ok: true, status: 200, json: async () => ({ data: { status: 'provisioning', step: 'preferences_set' } }) },
      failure(500),
      failure(500),
      failure(500),
    ];
    fetchMock.mockImplementation(() => Promise.resolve(seq[fetchMock.mock.calls.length - 1]));
    await act(async () => {
      render(<ProvisioningProgress signupRequestId="sr-1" />);
    });
    await tick();
    await tick();
    await tick();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Done');
    expect(rows[1]).toHaveTextContent('Waiting');
    expect(rows[2]).toHaveTextContent('Not started');
  });

  it('live: links to the portal only when this signup saved a slug', async () => {
    window.localStorage.setItem(
      'pp.signup.draft.v1',
      JSON.stringify({ communityName: 'Bayview Towers', submittedSlug: 'bayview-towers', signupRequestId: 'sr-1' }),
    );
    await renderLive();
    expect(screen.getByRole('link', { name: /visit your portal/i })).toHaveAttribute('href', portalUrl('bayview-towers'));
    cleanup();
    window.localStorage.clear();
    await renderLive();
    expect(screen.queryByRole('link', { name: /visit your portal/i })).toBeNull();
  });

  it('draws no tinted box, round badge or shadow in any state', async () => {
    const states = [renderSettingUp, renderFailed, renderDelayed, renderLive];
    for (const go of states) {
      fetchMock.mockReset();
      await go();
      const html = document.body.innerHTML;
      expect(html).not.toMatch(/bg-status-/);
      expect(html).not.toMatch(/rounded-full/);
      expect(html).not.toMatch(/shadow-/);
      cleanup();
    }
  });

  it('failed: says Setup failed with a way back', async () => {
    await renderFailed();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Setup failed.');
    expect(alert).toHaveTextContent('Nothing was charged');
    expect(screen.getByRole('button', { name: /check again/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /contact support/i })).toHaveAttribute(
      'href',
      '/contact?from=signup-setup',
    );
    expect(screen.getByRole('link', { name: /go to login/i })).toHaveAttribute('href', '/auth/login');
  });

  it.each([
    ['setting up', 'renderSettingUp'],
    ['failed', 'renderFailed'],
    ['delayed', 'renderDelayed'],
    ['live', 'renderLive'],
  ] as const)('%s: exactly one main and one h1', async (_name, fn) => {
    const go = { renderSettingUp, renderFailed, renderDelayed, renderLive }[fn];
    await go();
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
