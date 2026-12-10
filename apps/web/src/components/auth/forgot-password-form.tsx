'use client';

import { useState, type FormEvent } from 'react';
import { forgotPasswordSchema } from '@/lib/auth/schemas';
import { requestPasswordReset } from '@/lib/auth/actions';
import { AuthError } from '@/components/auth/auth-frame';
import { Button } from '@/components/ui/button';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  function handleEmailChange(value: string): void {
    setEmail(value);
    if (error) {
      setError('');
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid email');
      return;
    }

    setLoading(true);

    try {
      const result = await requestPasswordReset(parsed.data.email);

      if (!result.success && result.rateLimitResult && !result.rateLimitResult.allowed) {
        setError(result.message);
        setLoading(false);
        return;
      }

      setMessage(result.message);
      setSubmitted(true);
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="space-y-3" data-testid="forgot-password-success">
        <StatusGlyph kind="done" label="Email sent" />
        <h2 className="text-lg font-medium text-content">Check your email</h2>
        <p className="text-sm text-content-secondary">{message}</p>
        <a href="/auth/login" className="inline-block text-sm text-content-link underline">
          Back to login
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" data-testid="forgot-password-form">
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-content-secondary mb-1">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => handleEmailChange(e.target.value)}
          className="w-full rounded-md border border-edge-strong px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          placeholder="you@example.com"
          disabled={loading}
        />
      </div>

      {error && <AuthError testId="forgot-password-error">{error}</AuthError>}

      <Button type="submit" disabled={loading} className="w-full md:w-full">
        {loading ? 'Sending...' : 'Send reset link'}
      </Button>

      <p className="text-center text-sm text-content-secondary">
        Remember your password?{' '}
        <a href="/auth/login" className="text-content-link hover:text-content-link underline">
          Log in
        </a>
      </p>
    </form>
  );
}
