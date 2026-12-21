// Characterization: how dates become budget months, and the per-month breakdown.
// Labels are explained in tests/fixtures/synthetic-ledger.mjs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadDataManager } from '../helpers/load-data-manager.mjs';
import { currentTimeZone, isSupportedTimeZone, eastOrUtcVsLosAngeles, byZone } from '../helpers/timezone.mjs';
import { ledger, MID_DECEMBER } from '../fixtures/synthetic-ledger.mjs';

const zit = isSupportedTimeZone ? it : it.skip;

describe(`budget month keys [TZ=${currentTimeZone}]`, () => {
  let dm;
  beforeEach(() => {
    ({ dm } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  it('OK: a "YYYY-MM" key is returned unchanged', () => {
    expect(dm.getBudgetMonthKey('2026-12')).toBe('2026-12');
    expect(dm.getBudgetMonthKey('2027-01')).toBe('2027-01');
  });

  it('OK: month keys are zero-padded from a 0-based month index', () => {
    expect(dm.getBudgetMonthKeyFromParts(2026, 0)).toBe('2026-01');
    expect(dm.getBudgetMonthKeyFromParts(2026, 11)).toBe('2026-12');
  });

  it('OK: an empty value means the current local month', () => {
    expect(dm.getBudgetMonthKey('')).toBe('2026-12');
    expect(dm.getBudgetMonthKey(null)).toBe('2026-12');
  });

  it('OK: mid-month calendar dates land in their own month in every time zone', () => {
    expect(dm.getBudgetMonthKey('2026-12-15')).toBe('2026-12');
    expect(dm.getBudgetMonthKey('2026-06-15')).toBe('2026-06');
  });

  it('OK: last-day-of-month dates stay in their month (incl. leap day)', () => {
    expect(dm.getBudgetMonthKey('2026-12-31')).toBe('2026-12');
    expect(dm.getBudgetMonthKey('2026-11-30')).toBe('2026-11');
    expect(dm.getBudgetMonthKey('2028-02-29')).toBe('2028-02');
  });

  zit('KNOWN BUG H6 (pinned): a 1st-of-month calendar date moves to the previous month west of UTC', () => {
    const inputs = ['2026-12-01', '2027-01-01', '2026-03-01', '2028-03-01', '2026-07-01'];
    const correct = ['2026-12', '2027-01', '2026-03', '2028-03', '2026-07'];
    // Los Angeles today: previous month, including the year boundary and a summer (DST) date.
    // Correct (all zones) = `correct`.
    const expected = eastOrUtcVsLosAngeles(correct, ['2026-11', '2026-12', '2026-02', '2028-02', '2026-06']);
    expect(inputs.map((d) => dm.getBudgetMonthKey(d))).toEqual(expected);
  });
  it.todo('H6 fix (Phase 2): calendar dates "YYYY-MM-DD" map to the same month in every time zone');

  zit('OK: full ISO timestamps are read in the user\'s local time', () => {
    // 2026-12-31T20:00Z is already 1 January 2027 in Manila; that is the correct local month.
    const expected = byZone({ UTC: ['2026-12', '2026-11'], 'America/Los_Angeles': ['2026-12', '2026-11'], 'Asia/Manila': ['2027-01', '2026-12'] });
    expect([dm.getBudgetMonthKey('2026-12-31T20:00:00.000Z'), dm.getBudgetMonthKey('2026-11-30T23:30:00.000Z')]).toEqual(expected);
  });

  it('QUESTIONABLE (pinned): an invalid date silently becomes the current month', () => {
    expect(dm.getBudgetMonthKey('not-a-date')).toBe('2026-12');
  });

  it('OK: an expense\'s explicit budgetMonth wins over its date (intentional, plan §4)', () => {
    expect(dm.getExpenseBudgetMonth({ date: '2026-12-28', budgetMonth: '2027-01' })).toBe('2027-01');
  });

  zit('KNOWN BUG H6 (pinned): a legacy expense without budgetMonth on the 1st shifts month west of UTC', () => {
    // Correct (all zones): '2026-12'.
    expect(dm.getExpenseBudgetMonth({ date: '2026-12-01' })).toBe(eastOrUtcVsLosAngeles('2026-12', '2026-11'));
  });

  it('OK: month labels show the same calendar month; bad keys give an empty label', () => {
    const label = dm.formatBudgetMonthLabel('2026-12');
    expect(label).toContain('2026');
    expect(label).toBe(new Date(2026, 11, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
    expect(dm.formatBudgetMonthLabel('garbage')).toBe('');
    expect(dm.formatBudgetMonthLabel('2026')).toBe('');
  });
});

describe(`budget month breakdown [TZ=${currentTimeZone}]`, () => {
  let dm;
  beforeEach(() => {
    ({ dm } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  const summarize = (months) => months.map(({ key, income, expenses, savings, remaining }) => ({ key, income, expenses, savings, remaining }));

  zit('KNOWN BUG H6 (pinned): per-month figures for the synthetic ledger', () => {
    const { income, expenses, savings } = ledger();
    const result = summarize(dm.getBudgetMonthBreakdown(income, expenses, savings));
    expect(result.map((m) => m.key)).toEqual(['2027-01', '2026-12', '2026-11']);   // OK: newest first

    // Correct (all zones) = the UTC/Manila figures. In Los Angeles the 1 Dec salary (1000) and the
    // legacy 1 Dec grocery expense (20) are counted in November instead.
    const expected = eastOrUtcVsLosAngeles(
      { '2027-01': [0, 75, 0, -75], '2026-12': [1250.25, 320.10, 100, 830.15], '2026-11': [500, 49.99, 50, 400.01] },
      { '2027-01': [0, 75, 0, -75], '2026-12': [250.25, 300.10, 100, -149.85], '2026-11': [1500, 69.99, 50, 1380.01] }
    );
    for (const month of result) {
      const [inc, exp, sav, rem] = expected[month.key];
      expect(month.income).toBeCloseTo(inc, 9);
      expect(month.expenses).toBeCloseTo(exp, 9);
      expect(month.savings).toBeCloseTo(sav, 9);
      expect(month.remaining).toBeCloseTo(rem, 9);
    }
  });

  it('OK: no money is lost overall: the months always add up to the ledger total (1155.16)', () => {
    const { income, expenses, savings } = ledger();
    const total = dm.getBudgetMonthBreakdown(income, expenses, savings).reduce((sum, m) => sum + m.remaining, 0);
    expect(total).toBeCloseTo(1155.16, 9);
  });

  it('KNOWN BUG M8 (pinned): floating-point money: 0.10 + 0.20 - 0.30 leaves a tiny positive remainder', () => {
    const months = dm.getBudgetMonthBreakdown(
      [{ amount: '0.10', date: '2026-12-15' }, { amount: '0.20', date: '2026-12-15' }],
      [{ amount: '0.30', date: '2026-12-15', budgetMonth: '2026-12' }],
      []
    );
    // Correct: exactly 0.
    expect(months[0].remaining).not.toBe(0);
    expect(months[0].remaining).toBe(5.551115123125783e-17);
  });
  it.todo('M8 fix (Phase 2): money is summed in integer cents, so 0.10 + 0.20 - 0.30 is exactly 0');

  it('KNOWN BUG H3/M8 (pinned): an amount with a thousands separator counts as 0 in the breakdown', () => {
    const months = dm.getBudgetMonthBreakdown([{ amount: '1,234.50', date: '2026-12-15' }], [], []);
    // Correct: 1234.50, or the value is rejected when entered. (The dashboard reads the same value as 1: see dashboard tests.)
    expect(months[0].income).toBe(0);
  });
  it.todo('H3 fix (Phase 1/2): invalid or formatted amounts are rejected on the server, never stored');
});

describe(`months offered for spending (getAvailableBudgetMonths) [TZ=${currentTimeZone}]`, () => {
  let dm, api;
  beforeEach(() => {
    ({ dm, api } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  zit('KNOWN BUG H6 (pinned): in Los Angeles, December is not offered although its salary arrived on 1 December', async () => {
    const { income, expenses, savings } = ledger();
    api.seed('income', income); api.seed('expenses', expenses); api.seed('savings', savings);
    const keys = (await dm.getAvailableBudgetMonths()).map((m) => m.key);
    // Correct (all zones): ['2026-12', '2026-11'].
    expect(keys).toEqual(eastOrUtcVsLosAngeles(['2026-12', '2026-11'], ['2026-11']));
  });

  it('OK: a month with expenses but no income is not offered', async () => {
    api.seed('expenses', [{ amount: '75.00', date: '2026-12-28', budgetMonth: '2027-01' }]);
    expect(await dm.getAvailableBudgetMonths()).toEqual([]);
  });

  it('KNOWN ISSUE M9 (pinned, decision D1 open): a month that is fully spent or overspent is not offered', async () => {
    api.seed('income', [{ amount: '100.00', date: '2026-12-15' }, { amount: '100.00', date: '2026-11-15' }]);
    api.seed('expenses', [{ amount: '150.00', date: '2026-12-16', budgetMonth: '2026-12' }, { amount: '100.00', date: '2026-11-16', budgetMonth: '2026-11' }]);
    expect(await dm.getAvailableBudgetMonths()).toEqual([]);
  });
  it.todo('M9 decision D1 (Phase 2): overspending can be recorded, with a warning');

  it('KNOWN BUG M8 (pinned): a month left with a floating-point crumb (~5.6e-17) is offered as having money', async () => {
    api.seed('income', [{ amount: '0.10', date: '2026-12-15' }, { amount: '0.20', date: '2026-12-15' }]);
    api.seed('expenses', [{ amount: '0.30', date: '2026-12-16', budgetMonth: '2026-12' }]);
    // Correct: nothing is left, so the month is not offered.
    expect((await dm.getAvailableBudgetMonths()).map((m) => m.key)).toEqual(['2026-12']);
  });
});
