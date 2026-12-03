import { describe, expect, it } from 'vitest';
import {
  TRAVEL_ENFIELD_COMPANY_ID,
  shouldShowFinancialFields,
} from './financialVisibility';

describe('financialVisibility policy', () => {
  it('exposes the verified TravelEnfield company ID', () => {
    expect(TRAVEL_ENFIELD_COMPANY_ID).toBe('35fa8e36-04f7-4ce7-87c0-7ac23c7f4e64');
  });

  it('shows financials only for the TravelEnfield tenant', () => {
    expect(shouldShowFinancialFields(TRAVEL_ENFIELD_COMPANY_ID)).toBe(true);
  });

  it('hides financials for CANARA TALES and other existing tenants', () => {
    expect(shouldShowFinancialFields('canara-tales-company-id')).toBe(false);
    expect(shouldShowFinancialFields('some-other-existing-company-id')).toBe(false);
  });

  it('hides financials by default for future tenants', () => {
    expect(shouldShowFinancialFields('00000000-0000-4000-8000-000000000000')).toBe(false);
    expect(shouldShowFinancialFields(crypto.randomUUID())).toBe(false);
  });

  it('hides financials when the tenant identity cannot be confirmed', () => {
    expect(shouldShowFinancialFields(undefined)).toBe(false);
    expect(shouldShowFinancialFields(null)).toBe(false);
    expect(shouldShowFinancialFields('')).toBe(false);
  });

  it('does not exempt by email, slug, or display name', () => {
    expect(shouldShowFinancialFields('travelenfield@gmail.com')).toBe(false);
    expect(shouldShowFinancialFields('travelenfield-holidays')).toBe(false);
    expect(shouldShowFinancialFields('TravelEnfield Holidays')).toBe(false);
  });
});
