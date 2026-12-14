import { describe, expect, it } from 'vitest';
import { failureMessage } from '@/lib/api/failure-message';
import { ApiRequestError, NO_SERVER_MESSAGE } from '@/lib/api/request-json';

const FALLBACK = "We couldn't save this. Please try again.";

describe('failureMessage', () => {
  it("shows the server's words when it refused the request", () => {
    const error = new ApiRequestError('That email is already invited.', { status: 409 });
    expect(failureMessage(error, FALLBACK)).toBe('That email is already invited.');
  });

  it('shows a deliberate message on a server failure', () => {
    const error = new ApiRequestError('The code could not be emailed. Try again in a minute.', { status: 502 });
    expect(failureMessage(error, FALLBACK)).toBe('The code could not be emailed. Try again in a minute.');
  });

  it("shows the fallback for the error handler's catch-all", () => {
    const error = new ApiRequestError('An unexpected error occurred', { status: 500, code: 'INTERNAL_ERROR' });
    expect(failureMessage(error, FALLBACK)).toBe(FALLBACK);
  });

  it('shows the fallback when the answer carried no message', () => {
    expect(failureMessage(new ApiRequestError(NO_SERVER_MESSAGE, { status: 502 }), FALLBACK)).toBe(FALLBACK);
    expect(failureMessage(new ApiRequestError('', { status: 400 }), FALLBACK)).toBe(FALLBACK);
  });

  it('shows the fallback when the request never got an answer', () => {
    expect(failureMessage(new TypeError('Failed to fetch'), FALLBACK)).toBe(FALLBACK);
  });
});
