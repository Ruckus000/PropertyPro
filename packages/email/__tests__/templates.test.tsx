import { describe, it, expect, beforeEach } from "vitest";
import { render } from "@react-email/components";
import type { ComponentProps } from "react";
import {
  InvitationEmail,
  PasswordResetEmail,
  MeetingNoticeEmail,
  ComplianceAlertEmail,
  AnnouncementEmail,
  MaintenanceUpdateEmail,
  ResidentNoticeEmail,
  DocumentPostedEmail,
  NotificationDigestEmail,
  SignupVerificationEmail,
  AccountDeletionInitiatedEmail,
  AccountDeletionExecutedEmail,
  AccountRecoveredEmail,
} from "../src/index";
import type { CommunityBranding } from "../src/index";

const branding: CommunityBranding = {
  communityName: "Palm Gardens Condominium",
  logoUrl: "https://example.com/logo.png",
  accentColor: "#1a6b3f",
};

const brandingMinimal: CommunityBranding = {
  communityName: "Sunset Condos",
};

// ---------------------------------------------------------------------------
// InvitationEmail
// ---------------------------------------------------------------------------

describe("InvitationEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains invitee name", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("Jane Doe");
  });

  it("contains inviter name", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("John Smith");
  });

  it("contains community name from branding", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("Palm Gardens Condominium");
  });

  it("contains role", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Board Member"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("Board Member");
  });

  it("contains invite URL", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("https://example.com/invite/abc123");
  });

  it("shows custom expiration days", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
        expiresInDays={14}
      />,
    );
    expect(html).toContain("14 days");
  });

  it("includes community logo when provided", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("https://example.com/logo.png");
  });

  it("renders without logo when not provided", async () => {
    const html = await render(
      <InvitationEmail
        branding={brandingMinimal}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("Sunset Condos");
    expect(html).not.toContain("logo.png");
  });

  it("includes accent color in styles", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("#1a6b3f");
  });

  it("contains PropertyPro footer", async () => {
    const html = await render(
      <InvitationEmail
        branding={branding}
        inviteeName="Jane Doe"
        inviterName="John Smith"
        role="Owner"
        inviteUrl="https://example.com/invite/abc123"
      />,
    );
    expect(html).toContain("PropertyPro Florida");
  });
});

// ---------------------------------------------------------------------------
// PasswordResetEmail
// ---------------------------------------------------------------------------

describe("PasswordResetEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains user name", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
      />,
    );
    expect(html).toContain("Jane Doe");
  });

  it("contains reset URL", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
      />,
    );
    expect(html).toContain("https://example.com/reset/token123");
  });

  it("contains community name", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
      />,
    );
    expect(html).toContain("Palm Gardens Condominium");
  });

  it("shows custom expiration minutes", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
        expiresInMinutes={30}
      />,
    );
    expect(html).toContain("30 minutes");
  });

  it("contains Password Reset heading", async () => {
    const html = await render(
      <PasswordResetEmail
        branding={branding}
        userName="Jane Doe"
        resetUrl="https://example.com/reset/token123"
      />,
    );
    expect(html).toContain("Reset your password");
  });
});

// ---------------------------------------------------------------------------
// MeetingNoticeEmail
// ---------------------------------------------------------------------------

describe("MeetingNoticeEmail", () => {
  const CONDO_BOARD = { statute: "§718.112(2)(c)", leadDays: 2, givenInTime: true };
  const CONDO_OWNER = { statute: "§718.112(2)(d)", leadDays: 14, givenInTime: true };
  const HOA_BOARD = { statute: "§720.303(2)", leadDays: 2, givenInTime: true };

  function renderNotice(
    overrides: Partial<ComponentProps<typeof MeetingNoticeEmail>> = {},
  ) {
    return render(
      <MeetingNoticeEmail
        branding={branding}
        recipientName="Jane Doe"
        meetingTitle="Annual Budget Meeting"
        meetingDate="March 15, 2026"
        meetingTime="7:00 PM EST"
        location="Community Clubhouse"
        meetingType="owner"
        noticeRule={CONDO_OWNER}
        {...overrides}
      />,
    );
  }

  it("renders without errors", async () => {
    expect(await renderNotice()).toBeTruthy();
  });

  it("contains meeting title", async () => {
    expect(await renderNotice()).toContain("Annual Budget Meeting");
  });

  it("contains meeting date and time", async () => {
    const html = await renderNotice();
    expect(html).toContain("March 15, 2026");
    expect(html).toContain("7:00 PM EST");
  });

  it("contains location", async () => {
    expect(await renderNotice()).toContain("Community Clubhouse");
  });

  it("condo: cites the statute it is given and claims its 14-day window when given in time", async () => {
    const html = await renderNotice();
    expect(html).toContain(
      "Per Florida Statute §718.112(2)(d), this notice is provided at least 14 days before the meeting as required by law.",
    );
    expect(html).toContain("Meeting notice · §718.112(2)(d)");
    expect(html).toContain("Official meeting notice");
  });

  it("condo board meeting: 48 hours under §718.112(2)(c)", async () => {
    const html = await renderNotice({ meetingType: "board", noticeRule: CONDO_BOARD });
    expect(html).toContain("Per Florida Statute §718.112(2)(c), this notice is provided at least 48 hours");
  });

  it("board meeting that considers a special assessment: the window comes from the rule, not the meeting type", async () => {
    const html = await renderNotice({ meetingType: "board", noticeRule: { ...CONDO_BOARD, leadDays: 14 } });
    expect(html).toContain("at least 14 days before the meeting");
    expect(html).not.toContain("48 hours");
  });

  it("HOA: cites chapter 720, never §718", async () => {
    const html = await renderNotice({ meetingType: "board", noticeRule: HOA_BOARD });
    expect(html).toContain("Per Florida Statute §720.303(2), this notice is provided at least 48 hours");
    expect(html).toContain("Meeting notice · §720.303(2)");
    expect(html).not.toContain("§718");
  });

  it("apartment: no statute, no notice window and no official-notice framing", async () => {
    const html = await renderNotice({ noticeRule: null });
    expect(html).toContain("Annual Budget Meeting");
    expect(html).not.toContain("§");
    expect(html).not.toContain("Florida Statute");
    expect(html).not.toContain("required by law");
    expect(html).not.toContain("14 days");
    expect(html).not.toContain("Official meeting notice");
    expect(html).not.toContain("an official notice");
  });

  it("given inside its window: names the period without claiming it was met", async () => {
    const html = await renderNotice({ noticeRule: { ...CONDO_OWNER, givenInTime: false } });
    expect(html).toContain("Florida Statute §718.112(2)(d) sets the notice period for this meeting at 14 days.");
    expect(html).not.toContain("this notice is provided at least");
    expect(html).not.toContain("required by law");
  });

  it("includes agenda link when provided", async () => {
    const html = await renderNotice({ meetingType: "board", noticeRule: CONDO_BOARD, agendaUrl: "https://example.com/agenda/123" });
    expect(html).toContain("https://example.com/agenda/123");
    expect(html).toContain("View meeting agenda");
  });

  it("omits agenda link when not provided", async () => {
    expect(await renderNotice({ meetingType: "board", noticeRule: CONDO_BOARD })).not.toContain("View meeting agenda");
  });
});

// ---------------------------------------------------------------------------
// ComplianceAlertEmail
// ---------------------------------------------------------------------------

describe("ComplianceAlertEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="The Q4 2025 financial report has not been posted."
        dashboardUrl="https://example.com/compliance"
        severity="warning"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains alert title", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="The Q4 2025 financial report has not been posted."
        dashboardUrl="https://example.com/compliance"
        severity="warning"
      />,
    );
    expect(html).toContain("Missing Financial Report");
  });

  it("contains alert description", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="The Q4 2025 financial report has not been posted."
        dashboardUrl="https://example.com/compliance"
        severity="warning"
      />,
    );
    expect(html).toContain("Q4 2025 financial report has not been posted");
  });

  it("contains dashboard URL", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="The Q4 2025 financial report has not been posted."
        dashboardUrl="https://example.com/compliance"
        severity="warning"
      />,
    );
    expect(html).toContain("https://example.com/compliance");
  });

  it("shows severity badge", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="Report not posted."
        dashboardUrl="https://example.com/compliance"
        severity="critical"
      />,
    );
    expect(html).toContain("Critical");
  });

  it("shows due date when provided", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="Report not posted."
        dashboardUrl="https://example.com/compliance"
        severity="warning"
        dueDate="February 28, 2026"
      />,
    );
    expect(html).toContain("February 28, 2026");
  });

  it("includes Florida Statute §718.111(12)(g) reference", async () => {
    const html = await render(
      <ComplianceAlertEmail
        branding={branding}
        recipientName="Jane Doe"
        alertTitle="Missing Financial Report"
        alertDescription="Report not posted."
        dashboardUrl="https://example.com/compliance"
        severity="info"
      />,
    );
    expect(html).toContain("§718.111(12)(g)");
  });
});

// ---------------------------------------------------------------------------
// AnnouncementEmail
// ---------------------------------------------------------------------------

describe("AnnouncementEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed for maintenance next week."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains announcement title", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed for maintenance next week."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
      />,
    );
    expect(html).toContain("Pool Maintenance");
  });

  it("contains announcement body", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed for maintenance next week."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
      />,
    );
    expect(html).toContain("pool will be closed for maintenance");
  });

  it("contains author name", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
      />,
    );
    expect(html).toContain("Board of Directors");
  });

  it("contains portal URL", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
      />,
    );
    expect(html).toContain("https://example.com/announcements/1");
  });

  it("shows 'Important Announcement' heading when pinned", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
        isPinned={true}
      />,
    );
    expect(html).toContain("Important announcement");
  });

  it("shows 'New Announcement' heading when not pinned", async () => {
    const html = await render(
      <AnnouncementEmail
        branding={branding}
        recipientName="Jane Doe"
        announcementTitle="Pool Maintenance"
        announcementBody="The pool will be closed."
        authorName="Board of Directors"
        portalUrl="https://example.com/announcements/1"
        isPinned={false}
      />,
    );
    expect(html).toContain("New announcement");
  });
});

// ---------------------------------------------------------------------------
// MaintenanceUpdateEmail
// ---------------------------------------------------------------------------

describe("ResidentNoticeEmail", () => {
  const notice = (
    <ResidentNoticeEmail
      branding={brandingMinimal}
      recipientName="Jane Doe"
      category="Package delivery"
      title="New package received"
      description="UPS delivery for Jane Doe"
      actionUrl="https://example.com/dashboard/packages?communityId=1"
      actionLabel="View my packages"
      severity="info"
    />
  );

  it("renders the title, description and its own button", async () => {
    const html = await render(notice);
    expect(html).toContain("New package received");
    expect(html).toContain("UPS delivery for Jane Doe");
    expect(html).toContain("View my packages");
    expect(html).toContain('href="https://example.com/dashboard/packages?communityId=1"');
  });

  // It replaces the compliance alert for residents; none of that email's
  // board-only framing may come along with it.
  it("carries no compliance-alert wording", async () => {
    const html = await render(notice);
    expect(html).not.toMatch(/compliance/i);
    expect(html).not.toContain("718.111");
    expect(html).not.toContain("Board &amp; manager");
  });
});

describe("MaintenanceUpdateEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet in Unit 201"
        previousStatus="open"
        newStatus="in_progress"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains request title", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet in Unit 201"
        previousStatus="open"
        newStatus="in_progress"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("Leaky Faucet in Unit 201");
  });

  it("contains status change", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet in Unit 201"
        previousStatus="open"
        newStatus="in_progress"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("open");
    expect(html).toContain("in_progress");
  });

  it("contains notes when provided", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet"
        previousStatus="open"
        newStatus="in_progress"
        notes="Plumber scheduled for Thursday"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("Plumber scheduled for Thursday");
  });

  it("omits notes section when not provided", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet"
        previousStatus="open"
        newStatus="in_progress"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).not.toContain("Notes:");
  });

  it("contains recipient name", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet"
        previousStatus="open"
        newStatus="completed"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("Jane Doe");
  });

  it("contains community name from branding", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet"
        previousStatus="open"
        newStatus="completed"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("Palm Gardens Condominium");
  });

  it("contains portal URL", async () => {
    const html = await render(
      <MaintenanceUpdateEmail
        branding={branding}
        recipientName="Jane Doe"
        requestTitle="Leaky Faucet"
        previousStatus="open"
        newStatus="completed"
        portalUrl="https://example.com/maintenance/42"
      />,
    );
    expect(html).toContain("https://example.com/maintenance/42");
  });
});

// ---------------------------------------------------------------------------
// DocumentPostedEmail
// ---------------------------------------------------------------------------

describe("DocumentPostedEmail", () => {
  it("renders without errors", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toBeTruthy();
  });

  it("contains document title", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("Q4 2025 Financial Report");
  });

  it("contains document category when provided", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        documentCategory="Financial Reports"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("Financial Reports");
  });

  it("omits category when not provided", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).not.toContain("Category:");
  });

  it("contains uploader name", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("Board Treasurer");
  });

  it("contains community name from branding", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("Palm Gardens Condominium");
  });

  it("contains portal URL", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("https://example.com/documents/99");
  });

  it("contains Florida Statute reference", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={branding}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("718.111(12)(g)");
  });

  it("renders without logo when not provided", async () => {
    const html = await render(
      <DocumentPostedEmail
        branding={brandingMinimal}
        recipientName="Jane Doe"
        documentTitle="Q4 2025 Financial Report"
        uploadedByName="Board Treasurer"
        portalUrl="https://example.com/documents/99"
      />,
    );
    expect(html).toContain("Sunset Condos");
    expect(html).not.toContain("logo.png");
  });
});

// ---------------------------------------------------------------------------
// NotificationDigestEmail
// ---------------------------------------------------------------------------

describe("NotificationDigestEmail", () => {
  it("renders digest items with links", async () => {
    const html = await render(
      <NotificationDigestEmail
        branding={branding}
        recipientName="Jane Doe"
        frequency="daily_digest"
        portalUrl="https://example.com/dashboard"
        items={[
          {
            title: "Board Meeting",
            summary: "Tomorrow at 7:00 PM in the clubhouse",
            actionUrl: "https://example.com/meetings/7",
          },
          {
            title: "New Financial Report",
            summary: "Q4 report has been posted",
            actionUrl: "https://example.com/documents/99",
          },
        ]}
      />,
    );

    expect(html).toContain("Daily");
    expect(html).toContain("digest");
    expect(html).toContain("Board Meeting");
    expect(html).toContain("New Financial Report");
  });

  it("renders weekly label for weekly frequency", async () => {
    const html = await render(
      <NotificationDigestEmail
        branding={branding}
        recipientName="Jane Doe"
        frequency="weekly_digest"
        portalUrl="https://example.com/dashboard"
        items={[{ title: "Weekly Summary" }]}
      />,
    );

    expect(html).toContain("Weekly");
    expect(html).toContain("digest");
  });
});

// ---------------------------------------------------------------------------
// SignupVerificationEmail
// ---------------------------------------------------------------------------

describe("SignupVerificationEmail", () => {
  // The one call that sends it (apps/web/src/lib/auth/signup.ts).
  const sent = (
    <SignupVerificationEmail
      branding={{ communityName: "PropertyPro Florida" }}
      verificationLink="https://getpropertypro.com/auth/verify-signup?token_hash=abc&type=signup&b=def"
    />
  );

  /**
   * The copy this template owns: the paragraphs from its lede through its fine
   * print, as plain text. The shared masthead and footer are left out, so a
   * change to the layout cannot fail (or satisfy) these checks.
   */
  async function ownCopy(): Promise<string> {
    const paragraphs = (await render(sent, { plainText: true })).split(/\n\s*\n/);
    const first = paragraphs.findIndex((p) => p.includes("Thanks for starting"));
    const last = paragraphs.findIndex((p) => p.includes("The link works once"));
    expect(first, "lede not found").toBeGreaterThanOrEqual(0);
    expect(last, "fine print not found").toBeGreaterThanOrEqual(first);
    return paragraphs.slice(first, last + 1).join("\n\n");
  }

  it("links to the verification URL", async () => {
    expect(await render(sent)).toContain(
      "https://getpropertypro.com/auth/verify-signup?token_hash=abc&amp;type=signup&amp;b=def",
    );
  });

  it("tells the founder how to recover from a link that no longer works", async () => {
    const copy = await ownCopy();
    expect(copy).toContain("in the browser where you started signup");
    expect(copy).toContain("enter your email to get a new one");
  });

  // The link's lifetime is Supabase's email-link expiry, a project setting this
  // template cannot see. It used to promise 24 hours; the default is 1.
  it("promises no lifetime for the link", async () => {
    const copy = await ownCopy();
    const count =
      "\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty-four|forty-eight";
    expect(copy).not.toMatch(new RegExp(`\\b(${count})\\s+(hours?|minutes?|days?)\\b`, "i"));
    expect(copy).not.toMatch(/\bexpires?\s+(in|after|within)\b/i);
    expect(copy).not.toMatch(/\bvalid\s+(for|until)\b/i);
  });
});

// ---------------------------------------------------------------------------
// Account deletion lifecycle (D13): the copy must match what the cron does —
// 30 days in which the account works and can be cancelled, then turned off
// with support able to restore it, then personal details erased 6 months later.
// ---------------------------------------------------------------------------

/** Rendered HTML reduced to visible text, so assertions are not split by markup. */
async function renderText(element: React.ReactElement): Promise<string> {
  const html = await render(element);
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ");
}

describe("AccountDeletionInitiatedEmail", () => {
  it("states the real timeline with both dates", async () => {
    const text = await renderText(
      <AccountDeletionInitiatedEmail
        branding={brandingMinimal}
        recipientName="Marisol"
        coolingEndDate="September 24, 2026"
        purgeDate="March 24, 2027"
        cancelUrl="https://example.com/settings/account"
      />,
    );
    expect(text).toContain("Until September 24, 2026 · you can cancel");
    expect(text).toContain("September 24, 2026 · account turned off");
    expect(text).toContain("March 24, 2027 · personal details erased");
    // The old copy invented a 7-day cooling-off and a day-30 purge.
    expect(text).not.toMatch(/Days 1|Days 8|After day 30|All personal data/);
  });
});

describe("AccountDeletionExecutedEmail", () => {
  it("dates the recovery window and does not claim the record is already anonymised", async () => {
    const text = await renderText(
      <AccountDeletionExecutedEmail branding={brandingMinimal} recipientName="Marisol" purgeDate="March 24, 2027" />,
    );
    expect(text).toContain("Recovery window: until March 24, 2027");
    expect(text).toContain("March 24, 2027 · personal details erased");
    expect(text).not.toMatch(/anonymi[sz]ed/i);
  });
});

describe("AccountRecoveredEmail", () => {
  it("never claims the reader cancelled or requested anything", async () => {
    for (const wasDeactivated of [true, false]) {
      const text = await renderText(
        <AccountRecoveredEmail branding={brandingMinimal} recipientName="Marisol" wasDeactivated={wasDeactivated} />,
      );
      expect(text).not.toMatch(/you (cancel|request)|you did not request account recovery/i);
    }
  });

  it("says 'restored' only when the account had been turned off", async () => {
    const stopped = await renderText(
      <AccountRecoveredEmail branding={brandingMinimal} recipientName="Marisol" wasDeactivated={false} />,
    );
    expect(stopped).toContain("Account deletion canceled");
    expect(stopped).not.toContain("Account restored");

    const restored = await renderText(
      <AccountRecoveredEmail branding={brandingMinimal} recipientName="Marisol" wasDeactivated />,
    );
    expect(restored).toContain("Account restored");
    expect(restored).toContain("sign in again");
  });
});
