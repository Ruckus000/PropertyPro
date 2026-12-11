// page-template:exempt — bare frame (page-anatomy spec §10)
/**
 * Public demo landing page.
 *
 * Renders the published public-site template (when available) plus role entry.
 * Branding comes from `communities.branding` so admin edits stay in sync with
 * the main web app public site. Falls back to legacy `demo_instances.theme`
 * when branding is absent.
 *
 * Two HTML forms POST to /api/v1/demo/[slug]/enter with a hidden `role`
 * field so role selection works without client-side JavaScript.
 */
import { notFound, redirect } from 'next/navigation';
// AUTHZ: Demo lifecycle: landing page, entry, conversion, expiry cron, session helper
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { demoInstances, communities } from '@propertypro/db';
import { eq, and, isNull } from '@propertypro/db/filters';
import type { DemoTheme } from '@propertypro/db';
import type { CommunityType } from '@propertypro/shared';
import { resolveTheme, toCssVars, toFontLinks } from '@propertypro/theme';
import { getBrandingForCommunity } from '@/lib/api/branding';
import { resolveBrandingImageUrl } from '@/lib/branding/branding-image-url';
import { SITE_FONT_CLASS } from '@/lib/public-site/site-font';
import { findDemoTestPersonaUsers } from '@/lib/services/demo-conversion';
import { formatErrorForLog } from '@propertypro/shared/observability';
import { DEMO_TEST_PERSONAS, demoTestPersonaEmail } from '@propertypro/shared';
import { BareFrame } from '@/components/shared/bare-frame';
import { Button } from '@/components/ui/button';

interface DemoLandingPageProps {
  params: Promise<{ slug: string }>;
}

async function getDemoInstance(slug: string) {
  const db = createUnscopedClient();
  const rows = await db
    .select({
      id: demoInstances.id,
      slug: demoInstances.slug,
      prospectName: demoInstances.prospectName,
      theme: demoInstances.theme,
      seededCommunityId: demoInstances.seededCommunityId,
      communityName: communities.name,
      communityType: communities.communityType,
      demoExpiresAt: communities.demoExpiresAt,
      isDemo: communities.isDemo,
      communityDeletedAt: communities.deletedAt,
    })
    .from(demoInstances)
    .innerJoin(communities, eq(communities.id, demoInstances.seededCommunityId))
    .where(
      and(
        eq(demoInstances.slug, slug),
        isNull(demoInstances.deletedAt),
        isNull(communities.deletedAt),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

function legacyThemeFromInstance(instance: NonNullable<Awaited<ReturnType<typeof getDemoInstance>>>) {
  const theme = (instance.theme ?? {}) as DemoTheme;
  return {
    primaryColor: theme.primaryColor ?? '#2563eb', // design-tokens:exempt — theme color-picker default; feature product IS choosing a hex value
    logoPath: theme.logoPath ?? null,
  };
}

function communityTypeLabel(type: string): string {
  switch (type) {
    case 'condo_718':
      return 'Condominium';
    case 'hoa_720':
      return 'HOA';
    case 'apartment':
      return 'Apartment Community';
    default:
      return 'Community';
  }
}

export default async function DemoLandingPage({ params }: DemoLandingPageProps) {
  const { slug } = await params;

  const instance = await getDemoInstance(slug);

  if (!instance) {
    notFound();
  }

  // Post-conversion redirect: demo converted → show success page instead of dead-end entry form
  if (!instance.isDemo) {
    redirect(`/demo/${slug}/converted`);
  }

  const isExpired =
    instance.demoExpiresAt !== null && new Date(instance.demoExpiresAt) < new Date();

  const communityId = instance.seededCommunityId;
  if (!communityId) {
    notFound();
  }

  const legacy = legacyThemeFromInstance(instance);
  const branding = await getBrandingForCommunity(communityId);
  const typeCt = instance.communityType as CommunityType;
  const theme = resolveTheme(branding, instance.communityName, typeCt);
  const cssVars = toCssVars(theme);
  const fontLinks = toFontLinks(theme);
  const logoUrl =
    (await resolveBrandingImageUrl(communityId, branding?.logoPath ?? legacy.logoPath)) ?? theme.logoUrl;
  const primaryColor = theme.primaryColor ?? legacy.primaryColor;

  // PR #9d — demo public landing no longer falls into a JSX template
  // render. The block-model layout registry is the only public-site
  // render contract; demos surface the entry section directly.
  const typeLabel = communityTypeLabel(instance.communityType);
  const enterPath = `/api/v1/demo/${slug}/enter`;

  // An internal testing demo has one extra login per role; a prospect demo has none.
  // A failed lookup only hides the testing buttons; the prospect entry stays.
  const testPersonaEmails = isExpired
    ? new Set<string>()
    : new Set(
        (await findDemoTestPersonaUsers(slug).catch((err: unknown) => {
          console.warn('[demo landing] test-login lookup failed:', formatErrorForLog(err));
          return [];
        })).map((user) => user.email),
      );
  const testPersonas = DEMO_TEST_PERSONAS.filter((persona) =>
    testPersonaEmails.has(demoTestPersonaEmail(slug, persona.key)),
  );

  const entrySection = (
    <div>
      <h1 className="font-display text-2xl font-medium text-content">Your interactive demo</h1>

      <span className="mt-3 inline-block rounded-full bg-surface-subtle px-3 py-1 text-sm font-medium text-content-secondary">
        {typeLabel}
      </span>

      <p className="mt-4 text-base text-content-secondary">
        Welcome to your interactive demo. Choose how you&apos;d like to explore the platform.
      </p>

      <div className="mt-6 space-y-3">
        <form action={enterPath} method="POST">
          <input type="hidden" name="role" value="board" />
          <button
            type="submit"
            className="min-h-11 w-full rounded-md px-4 py-3 text-base font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 md:min-h-0"
            style={{
              backgroundColor: primaryColor,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ['--tw-ring-color' as any]: primaryColor,
            }}
          >
            Enter as Board Member
          </button>
        </form>

        <form action={enterPath} method="POST">
          <input type="hidden" name="role" value="resident" />
          <Button type="submit" variant="outline" size="lg" className="w-full">
            Enter as Resident
          </Button>
        </form>
      </div>

      {testPersonas.length > 0 && (
        <section className="mt-8 border-t border-edge pt-6">
          <h2 className="text-base font-semibold text-content">Testing roles</h2>
          <p className="mb-3 mt-1 text-sm text-content-secondary">
            Internal testing demo. Sign in as any role.
          </p>
          <div className="space-y-2">
            {testPersonas.map((persona) => (
              <form key={persona.key} action={enterPath} method="POST">
                <input type="hidden" name="role" value={persona.key} />
                <Button type="submit" variant="outline" size="lg" className="w-full justify-start">
                  Enter as {persona.label}
                </Button>
              </form>
            ))}
          </div>
        </section>
      )}

      <p className="mt-8 border-t border-edge pt-6 text-sm text-content-tertiary">
        Demo prepared for <span className="font-medium">{instance.prospectName}</span>
      </p>
    </div>
  );

  if (isExpired) {
    return (
      <BareFrame name={instance.communityName} logoUrl={logoUrl} width="narrow">
        <h1 className="font-display text-2xl font-medium text-content">This demo has expired</h1>
        <p className="mt-3 text-base text-content-secondary">
          The demo for <strong>{instance.communityName}</strong> is no longer available.
          Contact your PropertyPro representative for a new demo link.
        </p>
      </BareFrame>
    );
  }

  return (
    <>
      {fontLinks.map((href) => (
        // eslint-disable-next-line @next/next/no-page-custom-font
        <link key={href} rel="stylesheet" href={href} />
      ))}
      {/* Branded text falls back to Inter, as the public site does: a wrapper,
          because the element below carries `font-body` (see site-font.ts). */}
      <div className={SITE_FONT_CLASS}>
        <div style={cssVars} className="font-body">
          <BareFrame name={instance.communityName} logoUrl={logoUrl} width="narrow">
            {entrySection}
          </BareFrame>
        </div>
      </div>
    </>
  );
}
