/**
 * Rendered-UI test for the insurance hub and the wind-mitigation report detail
 * page on the page kit: the header, the attorney-reviewed disclaimers (always
 * imported from the constants, never retyped here), and which actions a
 * manager sees against an owner.
 */
import * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  policies: vi.fn(),
  reports: vi.fn(),
}));

vi.mock('@/hooks/use-insurance', () => ({
  useInsurancePolicies: () => h.policies(),
  useDeleteInsurancePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-wind-mitigation', () => ({
  useWindMitigationReports: () => h.reports(),
  useDeleteWindMitigationReport: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/components/insurance/insurance-policy-form-dialog', () => ({
  InsurancePolicyFormDialog: () => null,
}));
vi.mock('@/components/insurance/wind-mitigation-form-dialog', () => ({
  WindMitigationFormDialog: () => null,
}));
vi.mock('@/components/insurance/certificate-request-dialog', () => ({
  CertificateRequestDialog: () => null,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { InsuranceHubPage } from '@/components/insurance/insurance-hub-page';
import { WindMitigationReportDetail } from '@/components/insurance/wind-mitigation-report-detail';
import {
  INSURANCE_POLICY_EXPIRED_BANNER,
  INSURANCE_SUMMARY_DISCLAIMER,
  WIND_MITIGATION_EXPIRED_WARNING,
  WIND_MITIGATION_CARD_DISCLAIMER,
  WIND_MITIGATION_DISCLAIMER,
  WIND_MITIGATION_EXPIRY_CAPTION,
} from '@/lib/constants/insurance-disclaimers';

const policy = {
  id: 1,
  communityId: 7,
  policyType: 'property',
  carrierName: 'Citizens',
  policyNumber: 'P-1',
  coverageSummary: null,
  deductibleSummary: null,
  effectiveAt: '2030-01-10',
  expiresAt: '2031-01-10',
  agentName: 'Pat Agent',
  agentEmail: 'pat@agent.test',
  agentPhone: null,
  documentId: 5,
  createdAt: '',
  updatedAt: '',
  expiryBand: 'none',
  daysUntilExpiry: 400,
};

const report = {
  id: 9,
  communityId: 7,
  documentId: 6,
  formType: 'oir_b1_1802',
  formVersion: '2026_04',
  buildingLabel: 'Building A',
  inspectedAt: '2030-01-10',
  expiresAt: '2035-01-10',
  inspectorName: null,
  inspectorLicense: null,
  notes: null,
  createdAt: '',
  updatedAt: '',
  expiryBand: 'none',
  daysUntilExpiry: 900,
};

const HUB_DESCRIPTION =
  "Your association's master-policy summary and wind-mitigation reports. These are records for your reference — the insurer's policy and agent-issued documents control, and nothing here says whether coverage is adequate.";
const DETAIL_DESCRIPTION =
  "Wind-mitigation inspection report — a record for your reference. The insurer's policy and agent-issued documents control.";

function renderHub(canManage: boolean) {
  return render(
    <InsuranceHubPage
      communityId={7}
      communityName="Sunset Condos"
      canManage={canManage}
      ownUnits={[{ id: 1, label: 'Unit 1B' }]}
    />,
  );
}

function renderDetail(canManage: boolean) {
  return render(
    <WindMitigationReportDetail
      communityId={7}
      communityName="Sunset Condos"
      canManage={canManage}
      reportId={9}
      hubHref="/communities/7/insurance"
      reportName="OIR-B1-1802 (1–3 stories) — Building A"
    />,
  );
}

beforeEach(() => {
  h.policies.mockReturnValue({ data: [policy], isLoading: false, isError: false, refetch: vi.fn() });
  h.reports.mockReturnValue({ data: [report], isLoading: false, isError: false, refetch: vi.fn() });
});

describe('InsuranceHubPage', () => {
  it('paints the title and the exact description, with no header actions', () => {
    renderHub(true);
    expect(screen.getByRole('heading', { level: 1, name: 'Insurance' })).toBeTruthy();
    expect(screen.getByText(HUB_DESCRIPTION)).toBeTruthy();
    const header = document.querySelector('[data-page-header]') as HTMLElement;
    expect(within(header).queryAllByRole('button')).toHaveLength(0);
  });

  it('keeps the report title on the hub card, linked to its detail page', () => {
    renderHub(false);
    expect(
      screen.getByRole('link', { name: 'OIR-B1-1802 (1–3 stories) — Building A' }).getAttribute('href'),
    ).toBe('/communities/7/insurance/wind-mitigation/9');
  });

  it('shows both section disclaimers and the per-card disclaimer, verbatim from the constants', () => {
    renderHub(false);
    expect(screen.getByRole('heading', { level: 2, name: 'Master Policy' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Wind Mitigation' })).toBeTruthy();
    expect(screen.getByText(INSURANCE_SUMMARY_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_CARD_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_EXPIRY_CAPTION)).toBeTruthy();
  });

  it('keeps one filled button per card: Request a Certificate; Download Report and the add actions are outline', () => {
    renderHub(true);
    const filled = (name: RegExp | string) =>
      screen.getByRole('button', { name }).classList.contains('bg-interactive');
    expect(filled(/Request a Certificate for My Lender/)).toBe(true);
    expect(filled(/Download Report/)).toBe(false);
    expect(filled('Add Policy')).toBe(false);
    expect(filled('Add Report')).toBe(false);
  });

  it('gives a manager Add Policy, Add Report, Edit and Remove', () => {
    renderHub(true);
    expect(screen.getByRole('button', { name: 'Add Policy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Report' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2);
  });

  it('gives an owner none of the manager actions but keeps the resident ones', () => {
    renderHub(false);
    expect(screen.queryByRole('button', { name: 'Add Policy' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add Report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(screen.getByRole('button', { name: /Request a Certificate for My Lender/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download Report/ })).toBeTruthy();
  });

  it('keeps the disclaimers visible while loading and on error', () => {
    h.policies.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    h.reports.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    renderHub(false);
    expect(screen.getByText(INSURANCE_SUMMARY_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText("We couldn't load the wind-mitigation reports")).toBeTruthy();
  });
});

describe('WindMitigationReportDetail', () => {
  it('paints the report title and the exact description', () => {
    renderDetail(false);
    expect(
      screen.getByRole('heading', { level: 1, name: 'OIR-B1-1802 (1–3 stories) — Building A' }),
    ).toBeTruthy();
    expect(screen.getByText(DETAIL_DESCRIPTION)).toBeTruthy();
  });

  it('names the report once, in the h1, and not again as a card title', () => {
    renderDetail(false);
    expect(screen.getAllByText('OIR-B1-1802 (1–3 stories) — Building A')).toHaveLength(1);
    expect(screen.getByText(/2026 form \(effective April 1, 2026\) · Inspected/)).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
  });

  it('shows the card disclaimers verbatim', () => {
    renderDetail(false);
    expect(screen.getByText(WIND_MITIGATION_CARD_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_EXPIRY_CAPTION)).toBeTruthy();
  });

  it('makes Download Report the one filled button, and gives managers Edit and Remove', () => {
    renderDetail(true);
    const download = screen.getByRole('button', { name: /Download Report/ });
    // The filled variant is the only one carrying the primary fill.
    expect(download.classList.contains('bg-interactive')).toBe(true);
    expect(
      screen.getByRole('button', { name: /Send to My Insurance Agent/ }).classList.contains('bg-interactive'),
    ).toBe(false);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('hides Edit and Remove from an owner', () => {
    renderDetail(false);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('keeps the header and the removed-report message with a way back', () => {
    h.reports.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
    renderDetail(false);
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(
      screen.getByText('This wind-mitigation report is no longer available — it may have been removed.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Insurance' }).getAttribute('href')).toBe(
      '/communities/7/insurance',
    );
  });
});

describe('empty lists', () => {
  beforeEach(() => {
    h.policies.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
    h.reports.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
  });

  it('shows a manager exactly one Add Policy and one Add Report', () => {
    renderHub(true);
    expect(screen.getAllByRole('button', { name: 'Add Policy' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Add Report' })).toHaveLength(1);
  });

  it('shows an owner no add button and keeps both disclaimers', () => {
    renderHub(false);
    expect(screen.queryByRole('button', { name: 'Add Policy' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add Report' })).toBeNull();
    expect(screen.getByText(INSURANCE_SUMMARY_DISCLAIMER)).toBeTruthy();
    expect(screen.getByText(WIND_MITIGATION_DISCLAIMER)).toBeTruthy();
  });
});

describe('expired records', () => {
  it('shows the expired banner and the Expired word for an expired policy', () => {
    h.policies.mockReturnValue({
      data: [{ ...policy, expiryBand: 'expired', daysUntilExpiry: -3, expiresAt: '2020-01-10' }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderHub(false);
    expect(screen.getByText(INSURANCE_POLICY_EXPIRED_BANNER('January 10, 2020'))).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
  });

  it('asks for confirmation with the expired warning before an expired report downloads', () => {
    h.reports.mockReturnValue({
      data: [{ ...report, expiryBand: 'expired', daysUntilExpiry: -3, expiresAt: '2020-01-10' }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderDetail(false);
    screen.getByRole('button', { name: /Download Report/ }).click();
    expect(confirm).toHaveBeenCalledWith(WIND_MITIGATION_EXPIRED_WARNING('January 10, 2020'));
    confirm.mockRestore();
  });

  it('does not ask for confirmation for a current report', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderDetail(false);
    screen.getByRole('button', { name: /Download Report/ }).click();
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});

describe('certificate request button', () => {
  it('is disabled with the hint when the policy has no agent email', () => {
    h.policies.mockReturnValue({
      data: [{ ...policy, agentEmail: null }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderHub(false);
    const button = screen.getByRole('button', { name: /Request a Certificate for My Lender/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('Add the agent’s email to this policy to enable certificate requests.')).toBeTruthy();
  });

  it('is enabled and hintless when the agent email is on file', () => {
    renderHub(false);
    const button = screen.getByRole('button', { name: /Request a Certificate for My Lender/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/to enable certificate requests/)).toBeNull();
  });

  it('is hidden for a manager with no unit of their own, and shown to an owner with none linked', () => {
    const noUnits = (canManage: boolean) =>
      render(
        <InsuranceHubPage communityId={7} communityName="Sunset Condos" canManage={canManage} ownUnits={[]} />,
      );
    const { unmount } = noUnits(true);
    expect(screen.queryByRole('button', { name: /Request a Certificate for My Lender/ })).toBeNull();
    unmount();
    noUnits(false);
    expect(screen.getByRole('button', { name: /Request a Certificate for My Lender/ })).toBeTruthy();
  });
});
