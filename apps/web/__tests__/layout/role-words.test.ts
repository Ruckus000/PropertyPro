import { describe, expect, it } from 'vitest';
import { profileRoleLine, roleInWords } from '@/components/layout/role-words';

describe('roleInWords', () => {
  it('names the management roles whatever else is set', () => {
    expect(roleInWords('root_manager', true, 'board_president')).toBe('Root Manager');
    expect(roleInWords('property_manager', false, null)).toBe('Property Manager');
  });
  it('a resident with a board seat is named by the seat, owner or not', () => {
    expect(roleInWords('resident', true, 'board_president')).toBe('Board President');
    expect(roleInWords('resident', false, 'board_member')).toBe('Board Member');
  });
  it('else owner or tenant', () => {
    expect(roleInWords('resident', true, null)).toBe('Owner');
    expect(roleInWords('resident', false, null)).toBe('Tenant');
    expect(roleInWords('resident', true, 'something_else')).toBe('Owner');
  });
  it('null for no role', () => {
    expect(roleInWords(null, true, 'board_member')).toBeNull();
  });
});

describe('profileRoleLine', () => {
  it('adds the plan name for managers only', () => {
    expect(profileRoleLine('root_manager', false, null, 'professional')).toBe('Root Manager · Professional');
    expect(profileRoleLine('property_manager', false, null, null)).toBe('Property Manager · No plan');
    expect(profileRoleLine('property_manager', false, null, 'not-a-plan')).toBe('Property Manager · No plan');
    expect(profileRoleLine('resident', true, null, 'professional')).toBe('Owner');
  });
  it('nothing for a null role', () => {
    expect(profileRoleLine(null, false, null, 'professional')).toBeNull();
  });
});
