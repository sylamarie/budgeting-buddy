// Time-zone helpers. Run every zone with: npm run test:tz
// Results that depend on the time zone are written as a table keyed by zone.

export const SUPPORTED_TIME_ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Manila'];

const ALIASES = { 'Etc/UTC': 'UTC', 'Etc/GMT': 'UTC', GMT: 'UTC', 'Etc/Universal': 'UTC', Universal: 'UTC', Zulu: 'UTC' };
export const normalizeZone = (zone) => ALIASES[zone] || zone;

export const currentTimeZone = normalizeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
export const isSupportedTimeZone = SUPPORTED_TIME_ZONES.includes(currentTimeZone);

/** Pick the expected value for the current time zone. */
export function byZone(table) {
  for (const zone of SUPPORTED_TIME_ZONES) {
    if (!(zone in table)) throw new Error(`byZone table is missing ${zone}`);
  }
  if (!isSupportedTimeZone) throw new Error(`Unsupported time zone ${currentTimeZone}; use npm run test:tz`);
  return table[currentTimeZone];
}

/** Shorthand when UTC and Asia/Manila agree and only Los Angeles differs. */
export const eastOrUtcVsLosAngeles = (eastAndUtc, losAngeles) =>
  byZone({ UTC: eastAndUtc, 'Asia/Manila': eastAndUtc, 'America/Los_Angeles': losAngeles });
