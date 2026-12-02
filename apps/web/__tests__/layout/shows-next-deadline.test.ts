import { describe, expect, it } from 'vitest';
import { showsNextDeadline } from '@/components/layout/sidebar-model';

type Input = Parameters<typeof showsNextDeadline>[0];
const base: Input = {
  communityId: 7,
  portfolio: false,
  role: 'property_manager',
  isUnitOwner: false,
  designation: null,
  communityType: 'condo_718',
  isLapsed: false,
};
const f = (over: Partial<Input>) => showsNextDeadline({ ...base, ...over });

describe('showsNextDeadline', () => {
  it('a manager of a condo or an HOA sees it', () => {
    expect(f({})).toBe(true);
    expect(f({ role: 'root_manager' })).toBe(true);
    expect(f({ communityType: 'hoa_720' })).toBe(true);
  });
  it('a unit owner with a board seat sees it', () => {
    expect(f({ role: 'resident', isUnitOwner: true, designation: 'board_member' })).toBe(true);
    expect(f({ role: 'resident', isUnitOwner: true, designation: 'board_president' })).toBe(true);
  });
  it('owners without a seat, tenants and a seated tenant do not', () => {
    expect(f({ role: 'resident', isUnitOwner: true, designation: null })).toBe(false);
    expect(f({ role: 'resident', isUnitOwner: false, designation: null })).toBe(false);
    expect(f({ role: 'resident', isUnitOwner: false, designation: 'board_member' })).toBe(false);
  });
  it('apartments, no community, no role and portfolio pages do not', () => {
    expect(f({ communityType: 'apartment' })).toBe(false);
    expect(f({ communityType: null })).toBe(false);
    expect(f({ communityId: null })).toBe(false);
    expect(f({ role: null })).toBe(false);
    expect(f({ portfolio: true })).toBe(false);
  });
  it('a lapsed manager does not; a seated owner of a lapsed community does', () => {
    expect(f({ isLapsed: true })).toBe(false);
    expect(f({ isLapsed: true, role: 'resident', isUnitOwner: true, designation: 'board_member' })).toBe(true);
  });
});
