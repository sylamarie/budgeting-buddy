// Characterization: savings goals and contributions.
// Labels are explained in tests/fixtures/synthetic-ledger.mjs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadDataManager } from '../helpers/load-data-manager.mjs';
import { currentTimeZone, isSupportedTimeZone, eastOrUtcVsLosAngeles, byZone } from '../helpers/timezone.mjs';
import { MID_DECEMBER } from '../fixtures/synthetic-ledger.mjs';

const zit = isSupportedTimeZone ? it : it.skip;

describe(`savings goals [TZ=${currentTimeZone}]`, () => {
  let dm, api;
  beforeEach(() => {
    ({ dm, api } = loadDataManager());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(MID_DECEMBER));
  });
  afterEach(() => vi.useRealTimers());

  const goalWithHistory = () => api.seed('savings', [{
    goalName: 'Emergency Fund', targetAmount: 2000, savedAmount: 150,
    contributions: [
      { amount: 100, date: '2026-10-05T03:00:00.000Z', sourceType: 'contribution', budgetMonth: '2026-10', fundingCategory: 'Salary' },
      { amount: 50, date: '2026-11-10T03:00:00.000Z', sourceType: 'contribution', budgetMonth: '2026-11', fundingCategory: 'Freelance' }
    ]
  }])[0];
  const savingsByMonth = async () => Object.fromEntries(
    dm.getBudgetMonthBreakdown([], [], await dm.getSavings()).map((m) => [m.key, m.savings]));

  // ---- creating goals ----
  it('OK: a new goal with a starting amount records one "initial" contribution', async () => {
    const goal = await dm.addSavingsGoal('Emergency Fund', '2000', '100', '2026-12', 'Salary');
    expect(goal).toMatchObject({ goalName: 'Emergency Fund', savedAmount: 100 });
    expect(goal.contributions).toEqual([
      { amount: 100, date: MID_DECEMBER, sourceType: 'initial', budgetMonth: '2026-12', fundingCategory: 'Salary' }
    ]);
  });

  it('QUESTIONABLE (pinned): a new goal stores the target exactly as typed (text "2000", not a number)', async () => {
    const goal = await dm.addSavingsGoal('Emergency Fund', '2000', '0');
    expect(goal.targetAmount).toBe('2000');
  });

  it('OK: a new goal with no starting amount has no contributions', async () => {
    const goal = await dm.addSavingsGoal('Holiday', '500', '0');
    expect(goal.contributions).toEqual([]);
  });

  zit('OK: without a chosen month, the starting amount goes to the user\'s current local month', async () => {
    vi.setSystemTime(new Date('2026-12-31T20:00:00.000Z'));     // already 1 Jan 2027 in Manila
    const goal = await dm.addSavingsGoal('Holiday', '500', '50');
    expect(goal.contributions[0].budgetMonth).toBe(byZone({ UTC: '2026-12', 'America/Los_Angeles': '2026-12', 'Asia/Manila': '2027-01' }));
  });

  // ---- contributions ----
  it('OK: a normal contribution is appended and the total updates', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.addSavingsContribution(id, 25, '2026-12-10T03:00:00.000Z', '2026-12', 'Salary');
    expect(updated.savedAmount).toBe(175);
    expect(updated.contributions.at(-1)).toEqual({ amount: 25, date: '2026-12-10T03:00:00.000Z', sourceType: 'contribution', budgetMonth: '2026-12', fundingCategory: 'Salary' });
    expect(updated.contributions).toHaveLength(3);
  });

  it('KNOWN BUG M10 (pinned): contributing 500 to a goal with a 100 target silently applies only 100', async () => {
    const [{ id }] = api.seed('savings', [{ goalName: 'Small', targetAmount: 100, savedAmount: 0, contributions: [] }]);
    const updated = await dm.addSavingsContribution(id, 500, MID_DECEMBER, '2026-12', 'Salary');
    // Correct: warn the user (or ask), never silently drop 400.
    expect(updated.savedAmount).toBe(100);
    expect(updated.contributions.map((c) => c.amount)).toEqual([100]);
  });

  it('KNOWN BUG M10 (pinned): contributing to a goal that is already full does nothing, with no message', async () => {
    const [{ id }] = api.seed('savings', [{ goalName: 'Full', targetAmount: 100, savedAmount: 100,
      contributions: [{ amount: 100, date: MID_DECEMBER, budgetMonth: '2026-12', fundingCategory: 'Salary' }] }]);
    const patchesBefore = api.calls.filter((c) => c.method === 'PATCH').length;
    const result = await dm.addSavingsContribution(id, 10, MID_DECEMBER, '2026-12', 'Salary');
    expect(result.savedAmount).toBe(100);
    expect(api.calls.filter((c) => c.method === 'PATCH').length).toBe(patchesBefore);   // nothing saved
  });
  it.todo('M10 fix (Phase 2): a contribution above the target warns instead of silently clipping');

  const fullGoal = () => api.seed('savings', [{ goalName: 'Goal', targetAmount: 100, savedAmount: 100,
    contributions: [{ amount: 100, date: MID_DECEMBER, budgetMonth: '2026-12', fundingCategory: 'Salary' }] }])[0];

  it('OK: a negative contribution works as a withdrawal', async () => {
    const { id } = fullGoal();
    const updated = await dm.addSavingsContribution(id, -30, MID_DECEMBER, '2026-12', 'Salary');
    expect(updated.savedAmount).toBe(70);
    expect(updated.contributions.map((c) => c.amount)).toEqual([100, -30]);
  });

  it('QUESTIONABLE (pinned, like M10): a withdrawal larger than the balance is silently cut to the balance', async () => {
    const { id } = fullGoal();
    const updated = await dm.addSavingsContribution(id, -500, MID_DECEMBER, '2026-12', 'Salary');
    expect(updated.savedAmount).toBe(0);
    expect(updated.contributions.map((c) => c.amount)).toEqual([100, -100]);
  });

  it('OK: a goal with no target (0) has no cap', async () => {
    const [{ id }] = api.seed('savings', [{ goalName: 'Open', targetAmount: 0, savedAmount: 0, contributions: [] }]);
    expect((await dm.addSavingsContribution(id, 500, MID_DECEMBER, '2026-12', 'Salary')).savedAmount).toBe(500);
  });

  it('QUESTIONABLE (pinned, H3): a non-numeric contribution is ignored without any error', async () => {
    const { id } = goalWithHistory();
    const result = await dm.addSavingsContribution(id, 'abc', MID_DECEMBER, '2026-12', 'Salary');
    expect(result.savedAmount).toBe(150);
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  zit('KNOWN BUG H6 (pinned): a contribution dated "2026-12-01" with no chosen month lands in November west of UTC', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.addSavingsContribution(id, 10, '2026-12-01');
    // Correct (all zones): '2026-12'.
    expect(updated.contributions.at(-1).budgetMonth).toBe(eastOrUtcVsLosAngeles('2026-12', '2026-11'));
  });

  // ---- editing goals ----
  it('KNOWN BUG H5 (pinned): editing a goal with a month and source replaces its whole contribution history', async () => {
    const { id } = goalWithHistory();
    expect(await savingsByMonth()).toEqual({ '2026-11': 50, '2026-10': 100 });
    const updated = await dm.updateSavingsGoal(id, 'Emergency Fund (renamed)', '2000', '150', '2026-12', 'Salary');
    expect(updated.contributions).toEqual([
      { amount: 150, date: MID_DECEMBER, sourceType: 'edited', budgetMonth: '2026-12', fundingCategory: 'Salary' }
    ]);
    // Correct: renaming changes only the name; October and November keep 100 and 50.
    expect(await savingsByMonth()).toEqual({ '2026-12': 150 });
  });

  it('KNOWN BUG H5 (pinned): editing a goal to saved = 0 with a month and source erases all history', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.updateSavingsGoal(id, 'Emergency Fund', '2000', '0', '2026-12', 'Salary');
    expect(updated.contributions).toEqual([]);
    expect(updated.savedAmount).toBe(0);
  });
  it.todo('H5 fix (Phase 2): editing a goal never rewrites its contribution history');

  it('OK: editing a goal without a month/source keeps history and appends the difference as an "adjustment"', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.updateSavingsGoal(id, 'Emergency Fund', '2000', '200');
    expect(updated.contributions).toHaveLength(3);
    expect(updated.contributions.slice(0, 2).map((c) => c.amount)).toEqual([100, 50]);
    expect(updated.contributions[2]).toMatchObject({ amount: 50, date: MID_DECEMBER, sourceType: 'adjustment' });
    expect(updated.savedAmount).toBe(200);
  });

  it('QUESTIONABLE (pinned): today\'s +50 adjustment is booked to a past month (latest contribution: November, Freelance)', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.updateSavingsGoal(id, 'Emergency Fund', '2000', '200');
    expect(updated.contributions[2]).toMatchObject({ budgetMonth: '2026-11', fundingCategory: 'Freelance' });
  });

  it('QUESTIONABLE (pinned): lowering the saved amount books a negative adjustment to the latest funded month', async () => {
    const { id } = goalWithHistory();
    const updated = await dm.updateSavingsGoal(id, 'Emergency Fund', '2000', '120');
    expect(updated.contributions.at(-1)).toMatchObject({ amount: -30, sourceType: 'adjustment', budgetMonth: '2026-11', fundingCategory: 'Freelance' });
  });

  it('KNOWN BUG M10 (pinned): goal targets are not validated (text becomes 0, negatives are accepted)', async () => {
    const { id } = goalWithHistory();
    expect((await dm.updateSavingsGoal(id, 'Emergency Fund', 'abc', '150')).targetAmount).toBe(0);
    expect((await dm.updateSavingsGoal(id, 'Emergency Fund', '-50', '150')).targetAmount).toBe(-50);
  });

  // ---- reading goals ----
  it('OK: a legacy goal with only savedAmount gets one "legacy" contribution in the month it was created', async () => {
    api.seed('savings', [{ goalName: 'Old Goal', targetAmount: '500', savedAmount: '300', createdAt: '2026-10-15T00:00:00.000Z' }]);
    const [goal] = await dm.getSavings();
    expect(goal.targetAmount).toBe(500);
    expect(goal.savedAmount).toBe(300);
    expect(goal.contributions).toEqual([{ amount: 300, date: '2026-10-15T00:00:00.000Z', sourceType: 'legacy', budgetMonth: '2026-10', fundingCategory: '' }]);
  });

  it('OK: reading a goal turns text amounts into numbers and drops zero-amount contributions', async () => {
    api.seed('savings', [{ goalName: 'Mixed', targetAmount: '100', savedAmount: 0, contributions: [
      { amount: '40', date: MID_DECEMBER, budgetMonth: '2026-12' }, { amount: 0, date: MID_DECEMBER, budgetMonth: '2026-12' }] }]);
    const [goal] = await dm.getSavings();
    expect(goal.contributions.map((c) => c.amount)).toEqual([40]);
    expect(goal.savedAmount).toBe(40);
  });

  it('OK: the goal total comes from its contributions, not the stored savedAmount', () => {
    expect(dm.getSavingsGoalTotal({ savedAmount: 999, contributions: [{ amount: 100 }, { amount: 50 }] })).toBe(150);
    expect(dm.getSavingsGoalTotal({ savedAmount: '75', contributions: [] })).toBe(75);
  });

  it('OK: savings for one month add up across goals using each contribution\'s budget month', () => {
    const goals = [
      { contributions: [{ amount: 100, budgetMonth: '2026-12' }, { amount: 50, budgetMonth: '2026-11' }] },
      { contributions: [{ amount: 25, budgetMonth: '2026-12' }] }
    ];
    expect(dm.getSavingsTotalForMonth(goals, 11, 2026)).toBe(125);   // monthIndex 11 = December
    expect(dm.getSavingsTotalForMonth(goals, 10, 2026)).toBe(50);
  });
});
