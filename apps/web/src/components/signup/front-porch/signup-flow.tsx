'use client';

/**
 * Email-first signup, founder path, on the auth column (`AuthFrame`) with the
 * shared `StepStrip`:
 *
 *   email → check your email → name & type → place & size → you & web address
 *   → requirements → free trial (Embedded Checkout) → Stripe return page
 *
 * The emailed link signs the user in (`/auth/verify-signup`), and the page
 * server-renders straight into `type` once a confirmed session exists. Nothing
 * is written to `pending_signups` until the trial step, where
 * `POST /api/v1/auth/signup/details` turns the answers into a checkout-ready
 * row; see `lib/auth/signup-email-first.ts`.
 *
 * Answers live in localStorage, scoped to the signed-in address, until the
 * community is live ("Progress saves automatically"), so a refresh or a fresh
 * sign-in link — which opens a new tab — does not lose them.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleDashed,
  FileText,
  Info,
  Minus,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  SIGNUP_TRIAL_DAYS,
  getComplianceTemplate,
  type CommunityType,
} from '@propertypro/shared';
import { AuthFrame } from '@/components/auth/auth-frame';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { SignupAddressAutocomplete } from '@/components/signup/address-autocomplete';
import { startEmailFirstSignup } from '@/hooks/use-email-first-signup';
import { useSubdomainAvailability } from '@/hooks/use-subdomain-availability';
import { failureMessage } from '@/lib/api/failure-message';
import {
  SIGNUP_PLAN_OPTIONS,
  normalizeSignupSubdomain,
  type SignupPlanId,
} from '@/lib/auth/signup-schema';
import { StepStrip } from '@propertypro/ui/components/shared/step-strip';
import { cn } from '@/lib/utils';
import {
  APARTMENT_TOOLS,
  COMMUNITY_TYPES,
  REQUIREMENT_GROUP_LABELS,
  TYPE_ICONS,
  formatTrialEnd,
  getTypeMeta,
  isFloridaZip,
  isWebsiteRequired,
  maskEmail,
  portalHost,
} from './front-porch-data';
import { FieldError, StepFooter, choiceCardClass } from './step-parts';
import {
  clearSignupDraft,
  readSignupDraft,
  writeSignupDraft,
  type SignupDraft,
  type SignupStep,
} from './draft-storage';
import { TrialStep } from './trial-step';


/**
 * Where a server-side rejection of a field sends the user back to. A restored
 * draft can reach the trial step without re-running each step's checks, so the
 * server's answer has to land on the step that can fix it.
 */
const REJECTED_FIELD_STEPS: Record<string, { step: SignupStep; error: keyof Errors }> = {
  communityName: { step: 'type', error: 'communityName' },
  communityType: { step: 'type', error: 'communityType' },
  address: { step: 'place', error: 'address' },
  addressLine1: { step: 'place', error: 'address' },
  city: { step: 'place', error: 'address' },
  state: { step: 'place', error: 'address' },
  zipCode: { step: 'place', error: 'address' },
  county: { step: 'place', error: 'address' },
  unitCount: { step: 'place', error: 'unitCount' },
  primaryContactName: { step: 'you', error: 'primaryContactName' },
  candidateSlug: { step: 'you', error: 'slug' },
  // lib/auth/community-address-conflict.ts — the address already has a community.
  communityExists: { step: 'place', error: 'communityExists' },
};
const ORDER: readonly SignupStep[] = ['type', 'place', 'you', 'reveal', 'trial'];
const RESEND_COOLDOWN_S = 60;

type Errors = Partial<Record<
  | 'email'
  | 'communityName'
  | 'communityType'
  | 'address'
  | 'communityExists'
  | 'unitCount'
  | 'primaryContactName'
  | 'slug',
  string
>>;


function emptyDraft(initialType: CommunityType | null, initialPlan: SignupPlanId | null): SignupDraft {
  return {
    communityName: '',
    communityType: initialType,
    addressLine1: '',
    city: '',
    zipCode: '',
    county: '',
    addressKey: null,
    manualAddress: false,
    unitCount: '',
    primaryContactName: '',
    slug: '',
    slugDirty: false,
    planKey: initialPlan,
    step: 'type',
  };
}

export interface SignupFlowProps {
  /** `type` when the emailed link has already signed the user in. */
  initialStep: 'email' | 'type';
  sessionEmail: string | null;
  /**
   * Why the emailed link did not sign the user in, shown on the email step:
   * spent/expired, or opened in a browser other than the one that asked.
   */
  linkNotice: 'expired' | 'other-device' | null;
  initialType: CommunityType | null;
  initialPlan: SignupPlanId | null;
}

const LINK_NOTICES = {
  expired: 'That sign-in link has expired or was already used. Enter your email and we will send a new one.',
  'other-device':
    'This link was requested on a different device or browser. Open it there, or enter your email to get a new link on this one.',
} as const;

const LINK_NOTICE_TITLE = "That sign-in link didn't work";

/** A notice above a step's form: a warning (the emailed link) or a failed request. */
interface FormNotice {
  tone: 'warning' | 'danger';
  title: string;
  message: string;
}

/** The five steps after email verification, named for what each one asks. */
const STRIP_STEPS = ['Community', 'Address', 'You', 'Requirements', 'Trial'] as const;

export function SignupFlow({ initialStep, sessionEmail, linkNotice, initialType, initialPlan }: SignupFlowProps) {
  const [step, setStep] = useState<SignupStep>(initialStep);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [draft, setDraft] = useState<SignupDraft>(() => emptyDraft(initialType, initialPlan));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<FormNotice | null>(
    linkNotice ? { tone: 'warning', title: LINK_NOTICE_TITLE, message: LINK_NOTICES[linkNotice] } : null,
  );
  const [resendIn, setResendIn] = useState(0);
  const restored = useRef(false);

  // Restore answers saved before the inbox detour (signed-in steps only).
  useEffect(() => {
    if (restored.current || initialStep !== 'type') return;
    restored.current = true;
    const saved = sessionEmail ? readSignupDraft(sessionEmail) : null;
    if (saved) {
      setDraft((d) => ({ ...d, ...saved, step: 'type' }));
      if (saved.step && ORDER.includes(saved.step)) setStep(saved.step);
    }
  }, [initialStep, sessionEmail]);


  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  // "This address already has a community", and the founder's answer to it,
  // describe the address that was refused; an edited address needs neither.
  // Called from the edit handlers rather than an effect on the address, which
  // would also fire when a saved draft is restored and wipe the answer.
  const forgetAddressVerdict = useCallback(() => {
    setErrors((e) => (e.communityExists ? { ...e, communityExists: undefined } : e));
    setDraft((d) => (d.sharedAddressAcknowledged ? { ...d, sharedAddressAcknowledged: undefined } : d));
  }, []);

  const update = useCallback(<K extends keyof SignupDraft>(key: K, value: SignupDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    if (key === 'addressLine1' || key === 'zipCode') forgetAddressVerdict();
  }, [forgetAddressVerdict]);

  const type = draft.communityType;
  const meta = type ? getTypeMeta(type) : null;
  const units = Number.parseInt(draft.unitCount, 10);
  const unitsValid = Number.isFinite(units) && units > 0;
  const isApartment = type === 'apartment';
  const requirements = useMemo(() => (type ? getComplianceTemplate(type) : []), [type]);
  const slugCandidate = normalizeSignupSubdomain(draft.slugDirty ? draft.slug : draft.communityName);

  useEffect(() => {
    if (ORDER.includes(step) && sessionEmail) {
      writeSignupDraft({ ...draft, step, submittedSlug: slugCandidate, owner: sessionEmail.toLowerCase() });
    }
  }, [draft, step, slugCandidate, sessionEmail]);
  const plans = type ? SIGNUP_PLAN_OPTIONS[type] : [];
  const plan = plans.find((p) => p.id === draft.planKey) ?? plans[0] ?? null;
  const trialEnd = formatTrialEnd(SIGNUP_TRIAL_DAYS);

  // ---- web address availability: the shared debounced lookup ----
  // The signup's own saved row holds its slug; exclude it, or a user who went
  // back from the trial step would find their own address "taken".
  const availability = useSubdomainAvailability(step === 'you' ? slugCandidate : '', draft.signupRequestId);
  const host = portalHost(slugCandidate || 'your-community');
  const slugReady = availability?.normalizedSubdomain === slugCandidate && availability.available;
  const slugTaken = availability?.reason === 'taken' || availability?.reason === 'reserved';
  const slugMessage = !availability
    ? ''
    : availability.available
      ? `${host} is available`
      : slugTaken
        ? `${host} is taken.`
        : availability.message;

  // Trim the base, not the result, so a 63-character slug cannot come back as itself.
  const suggestionSuffix = `-${normalizeSignupSubdomain(draft.city).slice(0, 20) || 'fl'}`;
  const slugSuggestion = normalizeSignupSubdomain(
    `${slugCandidate.slice(0, 63 - suggestionSuffix.length)}${suggestionSuffix}`,
  );

  // ---- step validation ----
  function validate(current: SignupStep): Errors {
    const e: Errors = {};
    if (current === 'email') {
      const v = email.trim();
      if (!v) e.email = 'Enter your email address.';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) e.email = 'Enter a valid email address, like name@example.com.';
    }
    if (current === 'type') {
      if (draft.communityName.trim().length < 2) e.communityName = 'Enter your community name.';
      if (!draft.communityType) e.communityType = 'Choose the type of community.';
    }
    if (current === 'place') {
      if (!draft.addressLine1.trim()) {
        e.address = 'Enter your street address.';
      } else if (!draft.manualAddress && !draft.addressKey) {
        e.address = 'Choose an address from the list, or enter it manually.';
      } else if (draft.addressLine1.trim().length < 5) {
        e.address = 'Enter the street address.';
      } else if (!draft.city.trim()) {
        e.address = 'Enter the city.';
      } else if (!/^\d{5}$/.test(draft.zipCode.trim())) {
        e.address = 'Enter a 5-digit ZIP code.';
      } else if (!isFloridaZip(draft.zipCode.trim())) {
        e.address = 'Enter a Florida ZIP code. PropertyPro Florida serves Florida associations only.';
      } else if (draft.county.trim().length < 2) {
        e.address = 'Enter the county.';
      }
      if (!unitsValid) e.unitCount = `Enter the number of ${meta?.noun ?? 'units'}.`;
      else if (units > 20000) e.unitCount = 'Unit count is too large.';
    }
    if (current === 'you') {
      if (draft.primaryContactName.trim().length < 2) e.primaryContactName = 'Enter your name.';
      if (!slugReady) {
        e.slug = availability?.reason === 'checking' ? 'Still checking this web address…' : slugMessage || 'Choose a web address.';
      }
    }
    return e;
  }

  const fieldRef = (id: string) => (typeof document === 'undefined' ? null : document.getElementById(id));

  async function sendLink(address: string): Promise<boolean> {
    setBusy(true);
    setFormError(null);
    try {
      await startEmailFirstSignup(address);
      setSentTo(address.trim().toLowerCase());
      setResendIn(RESEND_COOLDOWN_S);
      return true;
    } catch (err) {
      setFormError({
        tone: 'danger',
        title: "We couldn't send the link",
        message: failureMessage(err, "We couldn't reach PropertyPro. Check your connection and try again."),
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    const e = validate(step);
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) {
      fieldRef(`fp-${first}`)?.focus();
      return;
    }
    if (step === 'email') {
      if (await sendLink(email)) setStep('verify');
      return;
    }
    const i = ORDER.indexOf(step);
    const following = ORDER[i + 1];
    if (following) setStep(following);
  }

  function back() {
    setErrors({});
    const i = ORDER.indexOf(step);
    const previous = ORDER[i - 1];
    if (previous) setStep(previous);
  }

  const onEnter = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void next();
    }
  };

  const stripIndex = (['type', 'place', 'you', 'reveal', 'trial'] as const).indexOf(
    step as 'type' | 'place' | 'you' | 'reveal' | 'trial',
  );
  const progress =
    stripIndex >= 0 ? <StepStrip steps={[...STRIP_STEPS]} current={stripIndex} label="Signup steps" /> : null;

  const communityName = draft.communityName.trim();
  const heading: { title: ReactNode; lede?: ReactNode } = (() => {
    switch (step) {
      case 'email':
        return {
          title: "Florida requires your association's website. Let's build yours together.",
          lede: "Start with your email. You'll choose a plan only after you've seen exactly what your community needs.",
        };
      case 'verify':
        return {
          title: 'Check your email',
          lede: (
            <>
              We sent a sign-in link to <strong className="font-semibold text-content">{maskEmail(sentTo)}</strong>.
              Open it on this device and you&apos;ll land right back here.
            </>
          ),
        };
      case 'type':
        return {
          title: "What's your community called?",
          lede: 'Use the name owners know. The legal name can come later.',
        };
      case 'place':
        return { title: `Where is ${communityName}, and how big is it?`, lede: meta?.intro };
      case 'you':
        return {
          title: "Last step: who's setting this up?",
          lede: 'Your name goes on the account, and the web address is where owners find your portal.',
        };
      case 'reveal':
        return {
          title: isApartment
            ? `Here's what your portal sets up for ${communityName}`
            : `Here's what Florida requires of ${communityName}`,
          lede: isApartment
            ? 'Apartments are not covered by §718 or §720, so nothing must be posted by statute. Your portal focuses on operations instead.'
            : `We mapped ${requirements.length} document categories from ${meta?.statute ?? ''}. Your dashboard tracks every one and tells you what to post next.`,
        };
      case 'trial':
        return {
          title: 'Start your free trial',
          lede: (
            <>
              Choose a plan. You won&apos;t be charged until{' '}
              <strong className="font-semibold text-content">{trialEnd.long}</strong>, and you can cancel anytime before
              then.
            </>
          ),
        };
    }
  })();

  let footer: { note: string; cta: string; onNext: () => void; onBack?: () => void } | null = null;
  if (step === 'type' || step === 'place' || step === 'you' || step === 'reveal') {
    footer = {
      note: step === 'reveal' ? 'Nothing is due today — this is your starting point.' : 'Progress saves automatically',
      cta: {
        type: 'Continue',
        place: 'Continue',
        you: 'See what Florida requires',
        reveal: `Start ${SIGNUP_TRIAL_DAYS}-day free trial`,
      }[step],
      onNext: () => void next(),
      onBack: step === 'type' ? undefined : back,
    };
  }

  return (
    <AuthFrame width="wide" progress={progress} title={heading.title} description={heading.lede}>
      {step === 'email' ? (
        <div className="flex flex-col gap-6">
          <p className="m-0 text-sm font-medium text-content-secondary">{SIGNUP_TRIAL_DAYS} days free</p>
          {formError ? (
            <AlertBanner status={formError.tone} variant="subtle" title={formError.title} description={formError.message} />
          ) : null}
          <div className="flex flex-col gap-4">
            <div>
              <label htmlFor="fp-email" className="mb-1.5 block text-sm font-medium text-content-secondary">
                Email
              </label>
              <input
                id="fp-email"
                type="email"
                autoComplete="email"
                placeholder="you@yourassociation.org"
                value={email}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'fp-email-error' : undefined}
                onChange={(ev) => setEmail(ev.target.value)}
                onKeyDown={onEnter}
                className={cn(
                  'h-12 w-full rounded-sm border bg-surface-card px-4 text-base text-content placeholder:text-content-placeholder',
                  errors.email ? 'border-status-danger' : 'border-edge-strong',
                )}
              />
              <FieldError id="fp-email-error" message={errors.email} />
            </div>
            <Button type="button" size="lg" className="w-full" onClick={() => void next()} loading={busy}>
              Continue with email
              <ArrowRight aria-hidden="true" />
            </Button>
            <p className="m-0 text-sm text-content-tertiary">
              We&apos;ll email you a secure sign-in link — no password to create.
            </p>
          </div>
          <p className="m-0 border-t border-edge pt-4 text-sm text-content-secondary">
            Already have an account?{' '}
            <Link href="/auth/login" className="text-content-link hover:text-content-link-hover hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      ) : null}

      {step === 'verify' ? (
        <div className="flex flex-col items-start gap-6">
          {formError ? (
            <AlertBanner
              status={formError.tone}
              variant="subtle"
              title={formError.title}
              description={formError.message}
              className="w-full"
            />
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={resendIn > 0 || busy}
            onClick={() => void sendLink(sentTo)}
            className="tabular-nums"
          >
            <RotateCcw aria-hidden="true" />
            {resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, '0')}` : 'Resend link'}
          </Button>
          <p className="m-0 text-sm text-content-tertiary">
            Don&apos;t see it? Check your spam or promotions folder.{' '}
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setStep('email');
              }}
              className="text-content-link hover:text-content-link-hover hover:underline"
            >
              Wrong email? Go back
            </button>
          </p>
        </div>
      ) : null}

      {step === 'type' ? (
        <div className="flex flex-col gap-6">
          {sessionEmail ? <SignedInAs email={sessionEmail} /> : null}
          <div>
            <label htmlFor="fp-communityName" className="mb-1.5 block text-sm font-medium text-content-secondary">
              Community name
            </label>
            <input
              id="fp-communityName"
              value={draft.communityName}
              maxLength={160}
              placeholder="e.g., Sunset Condominium Association"
              aria-invalid={Boolean(errors.communityName)}
              aria-describedby={errors.communityName ? 'fp-communityName-error' : undefined}
              onChange={(ev) => update('communityName', ev.target.value)}
              onKeyDown={onEnter}
              className={cn(
                'h-12 w-full rounded-sm border bg-surface-card px-4 text-base text-content placeholder:text-content-placeholder',
                errors.communityName ? 'border-status-danger' : 'border-edge-strong',
              )}
            />
            <FieldError id="fp-communityName-error" message={errors.communityName} />
          </div>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-content-secondary">Type of community</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {COMMUNITY_TYPES.map((t) => {
                const selected = draft.communityType === t.id;
                const Icon = TYPE_ICONS[t.id];
                return (
                  <button
                    key={t.id}
                    id={`fp-type-${t.id}`}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      update('communityType', t.id);
                      setErrors((e) => ({ ...e, communityType: undefined }));
                    }}
                    className={choiceCardClass(selected)}
                  >
                    <Icon className="size-5 text-content-secondary" aria-hidden="true" />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-lg font-semibold">{t.label}</span>
                      <span className="text-xs font-semibold text-content-secondary">{t.statute}</span>
                    </span>
                    <span className="text-sm text-content-secondary">{t.desc}</span>
                    {selected ? (
                      <Check className="absolute right-3 top-3 size-4 text-content" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
            <FieldError id="fp-communityType-error" message={errors.communityType} />
          </fieldset>
        </div>
      ) : null}

      {step === 'place' && meta ? (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <label htmlFor="fp-address" className="block text-sm font-medium text-content-secondary">
              Street address
            </label>
            {draft.manualAddress ? (
              <input
                id="fp-address"
                autoComplete="address-line1"
                value={draft.addressLine1}
                maxLength={240}
                aria-invalid={Boolean(errors.address)}
                onChange={(ev) => update('addressLine1', ev.target.value)}
                onKeyDown={onEnter}
                className={cn(
                  'h-12 w-full rounded-sm border bg-surface-card px-4 text-base text-content',
                  errors.address ? 'border-status-danger' : 'border-edge-strong',
                )}
              />
            ) : (
              <SignupAddressAutocomplete
                inputId="fp-address"
                value={draft.addressLine1}
                selectedSuggestionKey={draft.addressKey}
                invalid={Boolean(errors.address)}
                onValueChange={(value) => update('addressLine1', value)}
                onSelectedSuggestionChange={(key) => update('addressKey', key)}
                onSuggestionSelect={(s) => {
                  setDraft((d) => ({
                    ...d,
                    addressLine1: s.addressLine1,
                    city: s.city,
                    zipCode: s.zipCode,
                    county: s.county,
                    addressKey: s.key,
                  }));
                  setErrors((e) => ({ ...e, address: undefined }));
                  forgetAddressVerdict();
                }}
                // A typed address is not accepted here without a pick, so the
                // empty-results hint offers the manual form instead of "keep typing".
                onEnterManually={() => {
                  setErrors((e) => ({ ...e, address: undefined }));
                  setDraft((d) => ({ ...d, manualAddress: true, addressKey: null }));
                }}
              />
            )}
            {!draft.manualAddress && draft.addressKey ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-3 py-1 text-xs font-semibold text-status-success">
                  <Check className="size-3" aria-hidden="true" />
                  {draft.county} County
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-3 py-1 text-xs font-semibold text-status-success">
                  <Check className="size-3" aria-hidden="true" />
                  FL {draft.zipCode}
                </span>
                <span className="text-xs text-content-tertiary">Filled in from the address</span>
              </div>
            ) : null}
            {draft.manualAddress ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="fp-city" className="mb-1.5 block text-sm font-medium text-content-secondary">City</label>
                  <input
                    id="fp-city"
                    autoComplete="address-level2"
                    value={draft.city}
                    maxLength={100}
                    onChange={(ev) => update('city', ev.target.value)}
                    onKeyDown={onEnter}
                    className="h-12 w-full rounded-sm border border-edge-strong bg-surface-card px-4 text-base text-content"
                  />
                </div>
                <div>
                  <label htmlFor="fp-zip" className="mb-1.5 block text-sm font-medium text-content-secondary">ZIP code</label>
                  <input
                    id="fp-zip"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    placeholder="33131"
                    value={draft.zipCode}
                    maxLength={5}
                    onChange={(ev) => update('zipCode', ev.target.value.replace(/\D/g, ''))}
                    onKeyDown={onEnter}
                    className="h-12 w-full rounded-sm border border-edge-strong bg-surface-card px-4 text-base text-content"
                  />
                </div>
                <div>
                  <label htmlFor="fp-county" className="mb-1.5 block text-sm font-medium text-content-secondary">County</label>
                  <input
                    id="fp-county"
                    placeholder="Miami-Dade"
                    value={draft.county}
                    maxLength={120}
                    onChange={(ev) => update('county', ev.target.value)}
                    onKeyDown={onEnter}
                    className="h-12 w-full rounded-sm border border-edge-strong bg-surface-card px-4 text-base text-content"
                  />
                </div>
              </div>
            ) : null}
            <FieldError id="fp-address-error" message={errors.address} />
            {errors.communityExists ? (
              <AlertBanner
                status="warning"
                variant="subtle"
                actionPlacement="below"
                title={errors.communityExists}
                description="If you manage or live there, request access by searching for the association's name. Some addresses hold more than one association — a later condo phase, or a master and sub-association. If yours is one of those, you can continue."
                action={(
                  <div className="flex flex-wrap items-center gap-4">
                    <Link
                      href="/account/join-community"
                      className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-content-link hover:text-content-link-hover md:min-h-9"
                    >
                      Request to join
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        // Stays on this step: Continue still runs its checks.
                        update('sharedAddressAcknowledged', true);
                        setErrors((e) => ({ ...e, communityExists: undefined }));
                      }}
                      className="inline-flex min-h-11 items-center text-sm font-medium text-content-secondary underline underline-offset-4 hover:text-content md:min-h-9"
                    >
                      Continue as a separate association
                    </button>
                  </div>
                )}
              />
            ) : null}
            {draft.sharedAddressAcknowledged && !errors.communityExists ? (
              <p className="flex items-center gap-2 text-sm text-content-secondary">
                <Info className="size-4 shrink-0" aria-hidden="true" />
                Continuing as a separate association at this address.
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setErrors((e) => ({ ...e, address: undefined }));
                setDraft((d) => ({ ...d, manualAddress: !d.manualAddress, addressKey: null }));
              }}
              className="inline-flex min-h-9 items-center gap-2 self-start text-sm font-medium text-content-link hover:text-content-link-hover"
            >
              {draft.manualAddress ? (
                <>
                  <Search className="size-4" aria-hidden="true" />
                  Search Florida addresses instead
                </>
              ) : (
                <>
                  <PencilLine className="size-4" aria-hidden="true" />
                  Can&apos;t find it? Enter it manually
                </>
              )}
            </button>
          </div>
          <div>
            <label htmlFor="fp-unitCount" className="mb-1.5 block text-sm font-medium text-content-secondary">
              Number of {meta.noun}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Fewer"
                onClick={() => update('unitCount', String(Math.max(1, (unitsValid ? units : 1) - 1)))}
                className="flex h-12 w-12 items-center justify-center rounded-sm border border-edge-strong bg-surface-card text-content-secondary hover:bg-surface-hover"
              >
                <Minus className="size-4" aria-hidden="true" />
              </button>
              <input
                id="fp-unitCount"
                inputMode="numeric"
                placeholder="184"
                value={draft.unitCount}
                aria-invalid={Boolean(errors.unitCount)}
                aria-describedby={errors.unitCount ? 'fp-unitCount-error' : undefined}
                onChange={(ev) => update('unitCount', ev.target.value.replace(/\D/g, '').slice(0, 5))}
                onKeyDown={onEnter}
                className={cn(
                  'h-12 w-28 rounded-sm border bg-surface-card px-3 text-center text-lg font-semibold text-content',
                  errors.unitCount ? 'border-status-danger' : 'border-edge-strong',
                )}
              />
              <button
                type="button"
                aria-label="More"
                onClick={() => update('unitCount', String((unitsValid ? units : 0) + 1))}
                className="flex h-12 w-12 items-center justify-center rounded-sm border border-edge-strong bg-surface-card text-content-secondary hover:bg-surface-hover"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </div>
            <FieldError id="fp-unitCount-error" message={errors.unitCount} />
          </div>
          {unitsValid && type && !isApartment ? (
            isWebsiteRequired(type, units) ? (
              <AlertBanner
                status="info"
                variant="subtle"
                title="Website required"
                description={`With ${units} ${meta.noun}, ${meta.rule} applies. We will track all ${requirements.length} posting categories for you.`}
              />
            ) : (
              <AlertBanner
                status="neutral"
                variant="subtle"
                title={`Website optional at ${units} ${meta.noun}`}
                description={`Posting records online still answers owner questions before they are asked — and you are ready if you reach ${meta.threshold} ${meta.noun}.`}
              />
            )
          ) : null}
        </div>
      ) : null}

      {step === 'you' ? (
        <div className="flex flex-col gap-6">
          <div>
            <label htmlFor="fp-primaryContactName" className="mb-1.5 block text-sm font-medium text-content-secondary">
              Your name
            </label>
            <input
              id="fp-primaryContactName"
              autoComplete="name"
              placeholder="Dana Reyes"
              value={draft.primaryContactName}
              maxLength={120}
              aria-invalid={Boolean(errors.primaryContactName)}
              aria-describedby={errors.primaryContactName ? 'fp-primaryContactName-error' : undefined}
              onChange={(ev) => update('primaryContactName', ev.target.value)}
              onKeyDown={onEnter}
              className={cn(
                'h-12 w-full rounded-sm border bg-surface-card px-4 text-base text-content placeholder:text-content-placeholder',
                errors.primaryContactName ? 'border-status-danger' : 'border-edge-strong',
              )}
            />
            <FieldError id="fp-primaryContactName-error" message={errors.primaryContactName} />
          </div>
          <div>
            <label htmlFor="fp-slug" className="mb-1.5 block text-sm font-medium text-content-secondary">
              Web address
            </label>
            <div className="flex">
              <input
                id="fp-slug"
                value={draft.slugDirty ? draft.slug : slugCandidate}
                maxLength={63}
                aria-invalid={Boolean(errors.slug)}
                aria-describedby="fp-slug-status"
                onChange={(ev) => {
                  setDraft((d) => ({ ...d, slug: ev.target.value, slugDirty: true }));
                  setErrors((e) => ({ ...e, slug: undefined }));
                }}
                onKeyDown={onEnter}
                className={cn(
                  'h-12 min-w-0 flex-1 rounded-l-sm border border-r-0 bg-surface-card px-4 font-mono text-sm text-content',
                  errors.slug ? 'border-status-danger' : 'border-edge-strong',
                )}
              />
              <span className="flex items-center rounded-r-sm border border-edge-strong bg-surface-page px-4 font-mono text-sm text-content-secondary">
                {portalHost('x').slice(1)}
              </span>
            </div>
            <div
              id="fp-slug-status"
              aria-live="polite"
              className={cn(
                'mt-2 flex items-center gap-2 text-sm',
                slugReady ? 'text-status-success' : availability?.reason === 'checking' ? 'text-content-tertiary' : 'text-status-danger',
              )}
            >
              {slugReady ? <CheckCircle2 className="size-4" aria-hidden="true" /> : null}
              {errors.slug && !slugReady ? errors.slug : slugMessage}
            </div>
            {slugTaken ? (
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, slug: slugSuggestion, slugDirty: true }))}
                className="mt-1 inline-flex min-h-9 items-center font-mono text-sm font-medium text-content-link hover:text-content-link-hover"
              >
                Use {portalHost(slugSuggestion)}
              </button>
            ) : null}
            <p className="mt-1 text-sm text-content-tertiary">
              Owners will find your portal here, so choose carefully. It can&apos;t be changed after signup.
            </p>
          </div>
        </div>
      ) : null}

      {step === 'reveal' && meta ? (
        isApartment ? (
          <ul className="m-0 grid list-none grid-cols-1 gap-x-6 border-y border-edge p-0 sm:grid-cols-2">
            {APARTMENT_TOOLS.map(([title, desc]) => (
              <li key={title} className="flex items-start gap-3 border-b border-edge-subtle py-3 last:border-b-0">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-status-success" aria-hidden="true" />
                <span className="flex flex-col">
                  <span className="text-base font-semibold text-content">{title}</span>
                  <span className="text-sm text-content-secondary">{desc}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <RequirementGroups items={requirements} />
        )
      ) : null}

      {step === 'trial' && type && plan ? (
        <TrialStep
          communityType={type}
          plans={plans}
          selectedPlan={plan.id}
          onSelectPlan={(id) => update('planKey', id)}
          trialEnd={trialEnd}
          details={{
            primaryContactName: draft.primaryContactName.trim(),
            communityName: draft.communityName.trim(),
            addressLine1: draft.addressLine1.trim(),
            city: draft.city.trim(),
            state: 'FL',
            zipCode: draft.zipCode.trim(),
            county: draft.county.trim(),
            unitCount: units,
            communityType: type,
            candidateSlug: slugCandidate,
            ...(draft.sharedAddressAcknowledged ? { sharedAddressAcknowledged: true } : {}),
          }}
          onBack={back}
          onSaved={(id) => update('signupRequestId', id)}
          onRejected={(field, message) => {
            const target = REJECTED_FIELD_STEPS[field];
            if (!target) return false;
            setErrors({ [target.error]: message });
            setStep(target.step);
            return true;
          }}
        />
      ) : null}

      {footer ? <StepFooter {...footer} /> : null}
    </AuthFrame>
  );
}

function RequirementGroups({ items }: { items: ReturnType<typeof getComplianceTemplate> }) {
  const groups = new Map<string, typeof items[number][]>();
  for (const item of items) {
    const list = groups.get(item.category) ?? [];
    list.push(item);
    groups.set(item.category, list);
  }
  return (
    <div className="flex flex-col gap-6">
      {[...groups.entries()].map(([category, list]) => (
        <section key={category} className="flex flex-col gap-1" aria-labelledby={`fp-req-${category}`}>
          <div className="flex items-center gap-2">
            <h2 id={`fp-req-${category}`} className="m-0 text-sm font-semibold text-content">
              {REQUIREMENT_GROUP_LABELS[category as keyof typeof REQUIREMENT_GROUP_LABELS] ?? category}
            </h2>
            <span className="text-sm text-content-tertiary">{list.length}</span>
          </div>
          <ul className="m-0 list-none divide-y divide-edge-subtle border-y border-edge p-0">
            {list.map((item) => (
              <li key={item.templateKey} className="flex items-center gap-3 py-3">
                <FileText className="size-4 shrink-0 text-content-secondary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-content">{item.title}</div>
                  <div className="text-xs text-content-secondary">{item.statuteReference}</div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-status-warning">
                  <CircleDashed className="size-3" aria-hidden="true" />
                  Needed
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * Shown on the first question: the answers that follow are saved against this
 * account, so someone who arrived already signed in (a manager clicking a
 * marketing link, a shared computer) must be able to see it and switch.
 */
function SignedInAs({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-content-secondary">
      <span>
        Signed in as <strong className="font-semibold text-content">{email}</strong>
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            clearSignupDraft();
            const { createBrowserClient } = await import('@/lib/supabase/client');
            await createBrowserClient().auth.signOut();
          } finally {
            window.location.assign('/signup');
          }
        }}
        className="text-content-link hover:text-content-link-hover hover:underline"
      >
        Use a different email
      </button>
    </div>
  );
}
