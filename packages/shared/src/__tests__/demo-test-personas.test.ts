import { describe, expect, it } from 'vitest';
import {
  DEMO_TEST_PERSONAS,
  allDemoTestPersonaEmails,
  demoTestPersonaEmail,
  demoTestPersonasFor,
  findDemoTestPersona,
} from '../demo/test-personas';

describe('demo test personas', () => {
  it('gives condos and HOAs every role, board seats included', () => {
    for (const type of ['condo_718', 'hoa_720']) {
      expect(demoTestPersonasFor(type).map((p) => p.seedRole).sort()).toEqual(
        ['owner', 'owner', 'property_manager', 'root_manager', 'tenant'],
      );
    }
  });

  it('gives apartments no board seats', () => {
    const apartment = demoTestPersonasFor('apartment');
    expect(apartment.map((p) => p.seedRole).sort()).toEqual(['property_manager', 'root_manager', 'tenant']);
    expect(apartment.every((p) => p.designation === undefined)).toBe(true);
  });

  it('never collides with the board and resident logins every demo has', () => {
    const keys = DEMO_TEST_PERSONAS.map((p) => p.key);
    expect(keys).not.toContain('board');
    expect(keys).not.toContain('resident');
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("puts the demo's slug in every email, so a login belongs to one demo", () => {
    const emails = allDemoTestPersonaEmails('demo-qa-abc123');
    expect(emails).toHaveLength(DEMO_TEST_PERSONAS.length);
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) {
      expect(email.endsWith('@demo-qa-abc123.getpropertypro.com')).toBe(true);
    }
    expect(demoTestPersonaEmail('demo-qa-abc123', 'root-manager')).toBe(
      'demo-root-manager@demo-qa-abc123.getpropertypro.com',
    );
  });

  it('finds a persona by key and nothing else', () => {
    expect(findDemoTestPersona('root-manager')?.seedRole).toBe('root_manager');
    expect(findDemoTestPersona('super_admin')).toBeUndefined();
  });
});
