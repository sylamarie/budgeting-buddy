// Synthetic data only: invented amounts and categories, no real users or real money.
//
// HOW TO READ THE CHARACTERIZATION TESTS
//   "OK: ..."                       correct behavior; it should stay the same.
//   "KNOWN BUG <id> (pinned): ..."   today's WRONG behavior, pinned on purpose so a fix is a
//                                    deliberate, visible change. <id> is the finding in
//                                    docs/BUDGETING_BUDDY_2_0_PLAN.md §3. A comment gives the
//                                    correct value.
//   "QUESTIONABLE (pinned): ..."    current behavior with no finding ID yet; decide in a later phase.
//   it.todo("<id> fix ...")         the corrected behavior a later phase must implement.

/** "Today" for most tests: mid-December 2026, the same calendar day in all three time zones. */
export const MID_DECEMBER = '2026-12-15T12:00:00.000Z';

/** One user's ledger across Nov 2026 - Jan 2027, including month-boundary dates. */
export const ledger = () => ({
  income: [
    { amount: '1000.00', category: 'Salary', date: '2026-12-01' },     // 1st of month (H6)
    { amount: '500.00', category: 'Freelance', date: '2026-11-15' },
    { amount: '250.25', category: 'Freelance', date: '2026-12-31' }    // last day of month
  ],
  expenses: [
    { amount: '300.10', category: 'Rent', date: '2026-12-05', budgetMonth: '2026-12', fundingCategory: 'Salary', note: '' },
    { amount: '49.99', category: 'Transport', date: '2026-11-20', budgetMonth: '2026-11', fundingCategory: 'Freelance', note: '' },
    { amount: '20.00', category: 'Groceries', date: '2026-12-01' },                                                   // legacy: no budgetMonth
    { amount: '75.00', category: 'Insurance', date: '2026-12-28', budgetMonth: '2027-01', fundingCategory: 'Salary', note: 'paid early for January' }
  ],
  savings: [
    {
      goalName: 'Emergency Fund',
      targetAmount: 2000,
      savedAmount: 150,
      contributions: [
        { amount: 100, date: '2026-12-02T03:00:00.000Z', sourceType: 'contribution', budgetMonth: '2026-12', fundingCategory: 'Salary' },
        { amount: 50, date: '2026-11-10T03:00:00.000Z', sourceType: 'contribution', budgetMonth: '2026-11', fundingCategory: 'Freelance' }
      ]
    }
  ]
});

/** Totals of the ledger above, independent of time zone. */
export const LEDGER_TOTALS = { income: 1750.25, expenses: 445.09, savings: 150, target: 2000, spendable: 1155.16 };
