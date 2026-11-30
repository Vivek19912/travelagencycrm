import { describe, expect, it } from 'vitest';
import { stylishDayMealsText } from './stylish-pdf.service.js';

describe('stylishDayMealsText (Stylish PDF day-wise itinerary)', () => {
  it('shows breakfast only with its own No Transfer mode', () => {
    expect(
      stylishDayMealsText({
        meals: { breakfast: true, lunch: false, dinner: false },
        mealMode: null,
        mealPreferences: { breakfast: { mode: 'NO_TRANSFER', transferDetails: null } },
      }),
    ).toBe('Breakfast (No Transfer)');
  });

  it('shows lunch only with With Transfer + details', () => {
    expect(
      stylishDayMealsText({
        meals: { lunch: true },
        mealMode: null,
        mealPreferences: { lunch: { mode: 'WITH_TRANSFER', transferDetails: 'testingsdksd' } },
      }),
    ).toBe('Lunch (With Transfer: testingsdksd)');
  });

  it('shows dinner only with Hotel (canonical label for Include At Hotel)', () => {
    expect(
      stylishDayMealsText({
        meals: { dinner: true },
        mealMode: null,
        mealPreferences: { dinner: { mode: 'INCLUDE_AT_HOTEL', transferDetails: null } },
      }),
    ).toBe('Dinner (Hotel)');
  });

  it('shows breakfast + lunch with independent modes', () => {
    expect(
      stylishDayMealsText({
        meals: { breakfast: true, lunch: true },
        mealMode: null,
        mealPreferences: {
          breakfast: { mode: 'NO_TRANSFER', transferDetails: null },
          lunch: { mode: 'WITH_TRANSFER', transferDetails: 'van pickup' },
        },
      }),
    ).toBe('Breakfast (No Transfer), Lunch (With Transfer: van pickup)');
  });

  it('shows breakfast + dinner with independent modes', () => {
    expect(
      stylishDayMealsText({
        meals: { breakfast: true, dinner: true },
        mealMode: null,
        mealPreferences: {
          breakfast: { mode: 'INCLUDE_AT_HOTEL', transferDetails: null },
          dinner: { mode: 'NO_TRANSFER', transferDetails: null },
        },
      }),
    ).toBe('Breakfast (Hotel), Dinner (No Transfer)');
  });

  it('shows lunch + dinner with independent modes', () => {
    expect(
      stylishDayMealsText({
        meals: { lunch: true, dinner: true },
        mealMode: null,
        mealPreferences: {
          lunch: { mode: 'NO_TRANSFER', transferDetails: null },
          dinner: { mode: 'WITH_TRANSFER', transferDetails: null },
        },
      }),
    ).toBe('Lunch (No Transfer), Dinner (With Transfer)');
  });

  it('shows all three meals with the attached example data', () => {
    expect(
      stylishDayMealsText({
        meals: { breakfast: true, lunch: true, dinner: true },
        mealMode: 'INCLUDE_AT_HOTEL',
        mealPreferences: {
          breakfast: { mode: 'NO_TRANSFER', transferDetails: null },
          lunch: { mode: 'WITH_TRANSFER', transferDetails: 'testingsdksd' },
          dinner: { mode: 'INCLUDE_AT_HOTEL', transferDetails: null },
        },
      }),
    ).toBe(
      'Breakfast (No Transfer), Lunch (With Transfer: testingsdksd), Dinner (Hotel)',
    );
  });

  it('returns null when no meals are selected', () => {
    expect(stylishDayMealsText({ meals: {}, mealMode: null })).toBeNull();
    expect(
      stylishDayMealsText({ meals: { breakfast: false, lunch: false, dinner: false } }),
    ).toBeNull();
    expect(stylishDayMealsText({})).toBeNull();
  });

  it('falls back to legacy mealMode only when a meal has no per-meal preference', () => {
    expect(
      stylishDayMealsText({ meals: { breakfast: true }, mealMode: 'INCLUDE_AT_HOTEL' }),
    ).toBe('Breakfast (Hotel)');
    expect(
      stylishDayMealsText({ meals: { lunch: true }, mealMode: 'NO_TRANSFER' }),
    ).toBe('Lunch (No Transfer)');
  });

  it('never assigns one meal mode to another and never duplicates names', () => {
    const text = stylishDayMealsText({
      meals: { breakfast: true, lunch: true, dinner: true },
      mealMode: null,
      mealPreferences: {
        breakfast: { mode: 'NO_TRANSFER', transferDetails: null },
        lunch: { mode: 'WITH_TRANSFER', transferDetails: 'testingsdksd' },
        dinner: { mode: 'INCLUDE_AT_HOTEL', transferDetails: null },
      },
    })!;
    expect(text.match(/Breakfast/g)).toHaveLength(1);
    expect(text.match(/Lunch/g)).toHaveLength(1);
    expect(text.match(/Dinner/g)).toHaveLength(1);
    // Breakfast keeps its own No Transfer even though legacy/other meals differ.
    expect(text).toContain('Breakfast (No Transfer)');
    expect(text).not.toContain('Breakfast (Hotel)');
  });

  it('uses commas between meals with no yellow-dot or bullet separators', () => {
    const multi = stylishDayMealsText({
      meals: { breakfast: true, lunch: true, dinner: true },
      mealMode: null,
      mealPreferences: {
        breakfast: { mode: 'NO_TRANSFER', transferDetails: null },
        lunch: { mode: 'WITH_TRANSFER', transferDetails: 'testingsdksd' },
        dinner: { mode: 'INCLUDE_AT_HOTEL', transferDetails: null },
      },
    })!;
    expect(multi).not.toContain('•');
    expect(multi).not.toMatch(/^\s*,/);
    expect(multi).not.toMatch(/,\s*$/);
    expect(multi.split(', ')).toHaveLength(3);
    const single = stylishDayMealsText({
      meals: { breakfast: true },
      mealMode: null,
      mealPreferences: { breakfast: { mode: 'NO_TRANSFER', transferDetails: null } },
    })!;
    expect(single).not.toContain(',');
    expect(single).not.toContain('•');
  });

  it('prefers legacy mealsText verbatim when present', () => {
    expect(
      stylishDayMealsText({ mealsText: 'Veg dinner', meals: { breakfast: true } }),
    ).toBe('Veg dinner');
  });
});
