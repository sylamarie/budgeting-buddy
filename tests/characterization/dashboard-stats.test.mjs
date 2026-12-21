// Characterization: the dashboard figures (dataManager.getDashboardStats).
// Labels are explained in tests/fixtures/synthetic-ledger.mjs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadDataManager } from '../helpers/load-data-manager.mjs';
import { currentTimeZone, isSupportedTimeZone, eastOrUtcVsLosAngeles, byZone } from '../helpers/timezone.mjs';
import { ledger, LEDGER_TOTALS, MID_DECEMBER } from '../fixtures/synthetic-ledger.mjs';

const zit = isSupportedTimeZone ? it : it.skip;

describe(`dashboard figures [TZ=${currentTimeZone}]`, () => {
  let dm, api;
  const seedLedger = () => { const l = ledger(); api.seed('income', l.income); api.seed('expenses', l.expenses); api.seed('savings', l.savings); };

  beforeEach(() => {
    ({ dm, api } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  it('OK: an empty account shows zeros everywhere', async () => {
    expect(await dm.getDashboardStats()).toEqual({
      totalIncome: 0, totalExpenses: 0, monthlyIncome: 0, monthlyExpenses: 0, monthlySavings: 0,
      totalSavings: 0, totalTarget: 0, savingsProgress: 0, spendableBalance: 0, monthlySpendableBalance: 0
    });
  });

  it('OK: all-time totals, savings progress and spendable balance are the same in every time zone', async () => {
    seedLedger();
    const s = await dm.getDashboardStats();
    expect(s.totalIncome).toBeCloseTo(LEDGER_TOTALS.income, 9);
    expect(s.totalExpenses).toBeCloseTo(LEDGER_TOTALS.expenses, 9);
    expect(s.totalSavings).toBe(LEDGER_TOTALS.savings);
    expect(s.totalTarget).toBe(LEDGER_TOTALS.target);
    expect(s.savingsProgress).toBe(7.5);
    expect(s.spendableBalance).toBeCloseTo(LEDGER_TOTALS.spendable, 9);
  });

  zit('KNOWN BUG H6 (pinned): this month\'s figures in mid-December 2026', async () => {
    seedLedger();
    const s = await dm.getDashboardStats();
    // Correct (all zones) = the UTC/Manila values. In Los Angeles the 1 Dec salary (1000) and the
    // legacy 1 Dec expense (20) drop out of December, so December looks overspent.
    const expected = eastOrUtcVsLosAngeles(
      { monthlyIncome: 1250.25, monthlyExpenses: 320.10, monthlySavings: 100, monthlySpendableBalance: 830.15 },
      { monthlyIncome: 250.25, monthlyExpenses: 300.10, monthlySavings: 100, monthlySpendableBalance: -149.85 }
    );
    for (const [field, value] of Object.entries(expected)) expect(s[field], field).toBeCloseTo(value, 9);
  });

  zit('OK: "this month" follows the user\'s local clock (31 Dec 20:00 UTC is already January in Manila)', async () => {
    // Mid-month dates and explicit budget months only, so H6 does not affect this test.
    api.seed('income', [{ amount: '100.00', date: '2026-12-15' }]);
    api.seed('expenses', [
      { amount: '30.00', date: '2026-12-16', budgetMonth: '2026-12' },
      { amount: '75.00', date: '2026-12-28', budgetMonth: '2027-01' }
    ]);
    vi.setSystemTime(new Date('2026-12-31T20:00:00.000Z'));
    const s = await dm.getDashboardStats();
    const expected = byZone({
      UTC: 70,                   // still 31 December: 100 - 30
      'America/Los_Angeles': 70, // still 31 December: 100 - 30
      'Asia/Manila': -75         // already 1 January 2027: only the 75.00 budgeted for January
    });
    expect(s.monthlySpendableBalance).toBeCloseTo(expected, 9);
  });

  it('KNOWN BUG H3/M8 (pinned): an amount with a thousands separator counts as 1 on the dashboard', async () => {
    api.seed('income', [{ amount: '1,234.50', date: '2026-12-15' }]);
    const s = await dm.getDashboardStats();
    // Correct: 1234.50 (or rejected at entry). parseFloat stops at the comma. The month breakdown reads the same value as 0.
    expect(s.totalIncome).toBe(1);
    expect(s.monthlyIncome).toBe(1);
  });

  it('KNOWN BUG H3 (pinned): one non-numeric stored amount turns the dashboard totals into NaN', async () => {
    api.seed('income', [{ amount: '500.00', date: '2026-12-15' }, { amount: 'abc', date: '2026-12-16' }]);
    const s = await dm.getDashboardStats();
    // Correct: invalid amounts can't be stored (server validation), so totals stay numeric.
    expect(Number.isNaN(s.totalIncome)).toBe(true);
    expect(Number.isNaN(s.spendableBalance)).toBe(true);
  });
  it.todo('H3 fix (Phase 1/2): the dashboard can never show NaN because invalid amounts are rejected on the server');
});
