// Garmin's daily wellness responses carry per-minute series that dwarf the summary
// (a night of sleep is ~100k characters, 94% of it series). These helpers keep the
// summary and replace series with statistics or a short note.

export type SeriesStats = { count: number; min: number; max: number; avg: number };

/** Statistics over the numeric values; negatives are Garmin's "not measured" codes. */
export function seriesStats(values: unknown[]): SeriesStats | null {
  const nums = values.filter((v): v is number => typeof v === 'number' && v >= 0);
  if (nums.length === 0) return null;
  const sum = nums.reduce((a, b) => a + b, 0);
  return {
    count: nums.length,
    min: Math.min(...nums),
    max: Math.max(...nums),
    avg: Math.round((sum / nums.length) * 10) / 10,
  };
}

export const SLEEP_SERIES = {
  heartRate: 'sleepHeartRate',
  stress: 'sleepStress',
  bodyBattery: 'sleepBodyBattery',
  hrv: 'hrvData',
  respiration: 'wellnessEpochRespirationDataDTOList',
  movement: 'sleepMovement',
  restlessMoments: 'sleepRestlessMoments',
} as const;

export type SleepSeriesName = keyof typeof SLEEP_SERIES;

const SLEEP_STATS: [SleepSeriesName, string][] = [
  ['heartRate', 'value'],
  ['stress', 'value'],
  ['bodyBattery', 'value'],
  ['hrv', 'value'],
  ['respiration', 'respirationValue'],
];

/**
 * Sleep summary: every scalar field, dailySleepDTO, sleepLevels (stage segments),
 * hourly respiration averages, and min/max/avg of each overnight series. Series
 * named in `include` are returned in full. Responses without dailySleepDTO (the
 * Personal API's flat summary) are returned unchanged.
 */
export function summarizeSleep(raw: unknown, include: SleepSeriesName[] = []): unknown {
  if (!raw || typeof raw !== 'object' || !('dailySleepDTO' in raw)) return raw;
  const data = raw as Record<string, unknown>;
  const seriesKeys = new Set<string>(Object.values(SLEEP_SERIES));
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(data)) {
    if (!seriesKeys.has(key)) result[key] = value;
  }

  const stats: Record<string, SeriesStats | null> = {};
  for (const [name, field] of SLEEP_STATS) {
    const series = data[SLEEP_SERIES[name]];
    if (Array.isArray(series)) {
      stats[name] = seriesStats(series.map((p) => (p as Record<string, unknown>)?.[field]));
    }
  }
  result.overnightStats = stats;

  for (const name of include) {
    const key = SLEEP_SERIES[name];
    if (key in data) result[key] = data[key];
  }
  return result;
}

/**
 * Replaces every array longer than `maxItems` (at any depth) with a note giving its
 * length, so day-by-day and snapshot tools return summaries instead of series.
 */
export function omitLongSeries(data: unknown, hint: string, maxItems = 30): unknown {
  if (Array.isArray(data)) {
    if (data.length > maxItems) return { omitted: `${data.length}-item series; ${hint}` };
    return data.map((item) => omitLongSeries(item, hint, maxItems));
  }
  if (data && typeof data === 'object') {
    return Object.fromEntries(
      Object.entries(data as Record<string, unknown>).map(([k, v]) => [k, omitLongSeries(v, hint, maxItems)]),
    );
  }
  return data;
}
