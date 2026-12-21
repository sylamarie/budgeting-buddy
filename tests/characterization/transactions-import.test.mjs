// Characterization: what income/expense records look like when saved, and the CSV import logic.
// Labels are explained in tests/fixtures/synthetic-ledger.mjs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadDataManager, SYNTHETIC_USER } from '../helpers/load-data-manager.mjs';
import { currentTimeZone, isSupportedTimeZone, eastOrUtcVsLosAngeles } from '../helpers/timezone.mjs';
import { MID_DECEMBER } from '../fixtures/synthetic-ledger.mjs';

const zit = isSupportedTimeZone ? it : it.skip;

describe(`saving income and expenses [TZ=${currentTimeZone}]`, () => {
  let dm, api;
  beforeEach(() => {
    ({ dm, api } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  it('KNOWN ISSUE M8 (pinned): income is stored with the amount as text, exactly as typed', async () => {
    const item = await dm.addIncome('1000.00', 'Salary', '2026-12-01');
    expect(item).toMatchObject({ amount: '1000.00', category: 'Salary', date: '2026-12-01', userId: SYNTHETIC_USER.id });
    expect(typeof item.amount).toBe('string');   // Correct (Phase 2): integer cents, e.g. amountCents: 100000
  });

  it('OK: an expense keeps its explicit budget month, source and note', async () => {
    const item = await dm.addExpense('75.00', 'Insurance', '2026-12-28', '2027-01', 'Salary', 'paid early');
    expect(item).toMatchObject({ amount: '75.00', budgetMonth: '2027-01', fundingCategory: 'Salary', note: 'paid early' });
  });

  zit('KNOWN BUG H6 (pinned): an expense on the 1st with no budget month is SAVED with the previous month west of UTC', async () => {
    const item = await dm.addExpense('20.00', 'Groceries', '2026-12-01');
    // The wrong month is written into the stored record, not just displayed. Correct (all zones): '2026-12'.
    expect(item.budgetMonth).toBe(eastOrUtcVsLosAngeles('2026-12', '2026-11'));
    expect(item).toMatchObject({ fundingCategory: '', note: '' });
  });

  zit('KNOWN BUG H6 (pinned): editing an expense recalculates a missing budget month the same way', async () => {
    const [{ id }] = api.seed('expenses', [{ amount: '20.00', category: 'Groceries', date: '2026-12-05', budgetMonth: '2026-12' }]);
    const item = await dm.updateExpense(id, '22.00', 'Groceries', '2026-12-01');
    expect(item).toMatchObject({ amount: '22.00', budgetMonth: eastOrUtcVsLosAngeles('2026-12', '2026-11') });
  });

  it('OK: duplicate-detection signature normalizes amount (2 decimals), category and description', () => {
    expect(dm.getTransactionSignature('income', { amount: '10', date: '2026-12-01', category: ' Food ', description: 'X' }))
      .toBe('income|2026-12-01|10.00|food|x');
    expect(dm.getTransactionSignature('expenses', { amount: 45.5, date: '2026-12-04', category: 'Food' }))
      .toBe('expenses|2026-12-04|45.50|food|');
  });
});

describe(`CSV transaction import (importTransactions; no UI yet) [TZ=${currentTimeZone}]`, () => {
  let dm, api;
  beforeEach(() => {
    ({ dm, api } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  it('OK: an empty import does nothing', async () => {
    expect(await dm.importTransactions([])).toEqual({ importedIncome: 0, importedExpenses: 0, skipped: 0 });
  });

  it('OK: positive amounts become income, negative become expenses; duplicates and invalid rows are skipped', async () => {
    api.seed('expenses', [{ amount: '45.50', category: 'Food', date: '2026-12-04', description: 'Cafe' }]);
    const result = await dm.importTransactions([
      { date: '2026-12-03', amount: 1200, description: 'Payroll' },                     // income, default category
      { date: '2026-12-04', amount: -45.5, category: 'Food', description: 'Cafe' },     // duplicate of existing -> skipped
      { date: '2026-12-04', amount: -45.5, category: 'Food', description: 'Cafe 2' },   // new expense
      { date: '2026-12-04', amount: -45.5, category: 'Food', description: 'Cafe 2' },   // duplicate within the file -> skipped
      { date: '2026-12-05', amount: 0, description: 'Zero' },                           // skipped
      { date: '2026-12-05', amount: Number.NaN, description: 'NaN' },                   // skipped
      { amount: 10, description: 'No date' }                                            // skipped
    ]);
    expect(result).toEqual({ importedIncome: 1, importedExpenses: 1, skipped: 5 });
    const [income] = api.stored('income');
    expect(income).toMatchObject({ amount: 1200, category: 'Imported', budgetMonth: '2026-12', sourceType: 'csv_import', sourceName: 'Bank CSV Import', importedAt: MID_DECEMBER });
    expect(api.stored('expenses').filter((e) => e.description === 'Cafe 2')).toHaveLength(1);
  });

  zit('KNOWN BUG H6 (pinned): an imported row dated the 1st is stored in the previous month west of UTC', async () => {
    await dm.importTransactions([{ date: '2026-12-01', amount: 1200, description: 'Payroll' }]);
    // Correct (all zones): '2026-12'.
    expect(api.stored('income')[0].budgetMonth).toBe(eastOrUtcVsLosAngeles('2026-12', '2026-11'));
  });

  it('KNOWN ISSUE M8 (pinned): imported amounts are stored as numbers, typed amounts as text', async () => {
    await dm.importTransactions([{ date: '2026-12-04', amount: -45.5, category: 'Food', description: 'Cafe' }]);
    await dm.addExpense('45.50', 'Food', '2026-12-04', '2026-12', 'Salary', '');
    expect(api.stored('expenses').map((e) => typeof e.amount)).toEqual(['number', 'string']);
  });

  it('QUESTIONABLE (pinned): a text amount ("12") is skipped silently; imported expenses have no money source (relates to H7)', async () => {
    const result = await dm.importTransactions([
      { date: '2026-12-05', amount: '12', description: 'Text amount' },
      { date: '2026-12-06', amount: -9.99, category: 'Food', description: 'Snack' }
    ]);
    expect(result).toEqual({ importedIncome: 0, importedExpenses: 1, skipped: 1 });
    expect(api.stored('expenses')[0].fundingCategory).toBeUndefined();
  });

  it('QUESTIONABLE (pinned): a typed expense (with a note) is not seen as a duplicate of the same bank row', async () => {
    api.seed('expenses', [{ amount: '45.50', category: 'Food', date: '2026-12-04', note: 'Cafe' }]);
    const result = await dm.importTransactions([{ date: '2026-12-04', amount: -45.5, category: 'Food', description: 'Cafe' }]);
    expect(result).toEqual({ importedIncome: 0, importedExpenses: 1, skipped: 0 });
  });
});
