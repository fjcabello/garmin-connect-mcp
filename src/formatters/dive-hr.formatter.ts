export type DiveSample = {
  elapsedSec: number;
  depthM: number | null;
  heartRate: number | null;
  waterTempC: number | null;
};

export type DivePhaseName = 'descent' | 'bottom' | 'ascent' | 'safetyStop';

export type DivePhaseStats = {
  durationSec: number;
  avgHR: number | null;
  minHR: number | null;
  maxHR: number | null;
  avgDepthM: number | null;
};

export type DivePhases = Record<DivePhaseName, DivePhaseStats | null>;

export type DiveSeries = {
  elapsedSec: number[];
  depthM: (number | null)[];
  heartRate: (number | null)[];
  waterTempC: (number | null)[];
};

export type HrSource = 'wrist' | 'strap';

export type HrZoneMinutes = { z1: number; z2: number; z3: number; z4: number; z5: number };

export const DIVE_HR_UNITS: Record<string, string> = {
  elapsedSec: 'seconds since the start of the dive',
  depthM: 'metres',
  heartRate: 'beats per minute',
  waterTempC: 'degrees Celsius',
  durationSec: 'seconds',
  avgHR: 'beats per minute',
  minHR: 'beats per minute',
  maxHR: 'beats per minute',
  avgDepthM: 'metres',
};

export const BOTTOM_DEPTH_RATIO = 0.8;
export const SAFETY_STOP_MIN_DEPTH_M = 3;
export const SAFETY_STOP_MAX_DEPTH_M = 6;
export const SURFACE_DEPTH_M = 1;

const HEART_RATE_SENSOR_MARKER = 'HEART_RATE';
const ZONE_COUNT = 5;

type MetricDescriptor = { metricsIndex: number; key: string };

export type DiveDetailsResponse = {
  metricDescriptors?: MetricDescriptor[];
  activityDetailMetrics?: { metrics?: (number | null)[] }[];
};

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function extractDiveSamples(details: DiveDetailsResponse): DiveSample[] {
  const index = new Map((details.metricDescriptors ?? []).map((descriptor) => [descriptor.key, descriptor.metricsIndex]));
  const read = (metrics: (number | null)[] | undefined, key: string): number | null => {
    const position = index.get(key);
    return position === undefined ? null : asNumber(metrics?.[position]);
  };

  const rows = details.activityDetailMetrics ?? [];
  const firstTimestamp = rows.length > 0 ? read(rows[0]!.metrics, 'directTimestamp') : null;
  const samples: DiveSample[] = [];

  for (const row of rows) {
    const timestamp = read(row.metrics, 'directTimestamp');
    const elapsed =
      read(row.metrics, 'sumElapsedDuration') ??
      (timestamp !== null && firstTimestamp !== null ? (timestamp - firstTimestamp) / 1000 : null);
    if (elapsed === null) continue;
    samples.push({
      elapsedSec: elapsed,
      depthM: read(row.metrics, 'directDepth'),
      heartRate: read(row.metrics, 'directHeartRate'),
      waterTempC: read(row.metrics, 'directAirTemperature'),
    });
  }

  return samples.sort((a, b) => a.elapsedSec - b.elapsedSec);
}

function sampleWeights(samples: DiveSample[]): number[] {
  return samples.map((sample, i) => {
    const next = samples[i + 1];
    return next ? Math.max(0, next.elapsedSec - sample.elapsedSec) : 0;
  });
}

function phaseStats(samples: DiveSample[], weights: number[], indices: number[]): DivePhaseStats | null {
  if (indices.length === 0) return null;

  const durationSec = indices.reduce((sum, i) => sum + weights[i]!, 0);
  const weightedMean = (pick: (sample: DiveSample) => number | null): number | null => {
    const points = indices
      .map((i) => ({ value: pick(samples[i]!), weight: weights[i]! }))
      .filter((point): point is { value: number; weight: number } => point.value !== null);
    if (points.length === 0) return null;
    const totalWeight = points.reduce((sum, point) => sum + point.weight, 0);
    if (totalWeight === 0) return mean(points.map((point) => point.value));
    return points.reduce((sum, point) => sum + point.value * point.weight, 0) / totalWeight;
  };

  const heartRates = indices.map((i) => samples[i]!.heartRate).filter((value): value is number => value !== null);
  const avgHR = weightedMean((sample) => sample.heartRate);
  const avgDepth = weightedMean((sample) => sample.depthM);

  return {
    durationSec: round(durationSec, 0),
    avgHR: avgHR === null ? null : round(avgHR, 0),
    minHR: heartRates.length > 0 ? Math.min(...heartRates) : null,
    maxHR: heartRates.length > 0 ? Math.max(...heartRates) : null,
    avgDepthM: avgDepth === null ? null : round(avgDepth, 1),
  };
}

export function analyzeDivePhases(samples: DiveSample[]): { maxDepthM: number | null; phases: DivePhases } {
  const empty: DivePhases = { descent: null, bottom: null, ascent: null, safetyStop: null };
  const depths = samples.map((sample) => sample.depthM ?? 0);
  const maxDepth = depths.length > 0 ? Math.max(...depths) : 0;
  if (maxDepth <= SURFACE_DEPTH_M) return { maxDepthM: depths.length > 0 ? round(maxDepth, 1) : null, phases: empty };

  const firstUnderwater = depths.findIndex((depth) => depth >= SURFACE_DEPTH_M);
  const lastUnderwater = depths.length - 1 - [...depths].reverse().findIndex((depth) => depth >= SURFACE_DEPTH_M);
  const bottomThreshold = maxDepth * BOTTOM_DEPTH_RATIO;
  const firstBottom = depths.findIndex((depth) => depth >= bottomThreshold);
  const lastBottom = depths.length - 1 - [...depths].reverse().findIndex((depth) => depth >= bottomThreshold);
  const lastBelowSafetyStop = depths.length - 1 - [...depths].reverse().findIndex((depth) => depth > SAFETY_STOP_MAX_DEPTH_M);

  const descent: number[] = [];
  const bottom: number[] = [];
  const ascent: number[] = [];
  const safetyStop: number[] = [];

  for (let i = firstUnderwater; i <= lastUnderwater; i++) {
    const depth = depths[i]!;
    if (i < firstBottom) {
      descent.push(i);
    } else if (depth >= bottomThreshold && i <= lastBottom) {
      bottom.push(i);
    } else if (
      i > lastBottom &&
      i > lastBelowSafetyStop &&
      depth >= SAFETY_STOP_MIN_DEPTH_M &&
      depth <= SAFETY_STOP_MAX_DEPTH_M
    ) {
      safetyStop.push(i);
    } else if (i > lastBottom) {
      ascent.push(i);
    }
  }

  const weights = sampleWeights(samples);
  return {
    maxDepthM: round(maxDepth, 1),
    phases: {
      descent: phaseStats(samples, weights, descent),
      bottom: phaseStats(samples, weights, bottom),
      ascent: phaseStats(samples, weights, ascent),
      safetyStop: phaseStats(samples, weights, safetyStop),
    },
  };
}

export function resampleDiveSamples(samples: DiveSample[], intervalSec: number): DiveSeries {
  const series: DiveSeries = { elapsedSec: [], depthM: [], heartRate: [], waterTempC: [] };
  const push = (elapsedSec: number, group: DiveSample[]) => {
    const average = (pick: (sample: DiveSample) => number | null) =>
      mean(group.map(pick).filter((value): value is number => value !== null));
    const depth = average((sample) => sample.depthM);
    const heartRate = average((sample) => sample.heartRate);
    const temperature = average((sample) => sample.waterTempC);
    series.elapsedSec.push(round(elapsedSec, 0));
    series.depthM.push(depth === null ? null : round(depth, 2));
    series.heartRate.push(heartRate === null ? null : round(heartRate, 0));
    series.waterTempC.push(temperature === null ? null : round(temperature, 1));
  };

  if (intervalSec <= 0) {
    for (const sample of samples) push(sample.elapsedSec, [sample]);
    return series;
  }

  const buckets = new Map<number, DiveSample[]>();
  for (const sample of samples) {
    const bucket = Math.floor(sample.elapsedSec / intervalSec);
    const group = buckets.get(bucket);
    if (group) group.push(sample);
    else buckets.set(bucket, [sample]);
  }
  for (const [bucket, group] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    push(bucket * intervalSec, group);
  }
  return series;
}

export function detectHrSource(hasHeartRate: boolean, sensors: unknown): HrSource | null {
  if (!hasHeartRate) return null;
  const list = Array.isArray(sensors) ? sensors : [];
  return list.some((sensor) => JSON.stringify(sensor).includes(HEART_RATE_SENSOR_MARKER)) ? 'strap' : 'wrist';
}

export function zoneMinutesFromSeconds(seconds: (number | null)[]): HrZoneMinutes | null {
  if (seconds.length !== ZONE_COUNT || seconds.every((value) => value === null)) return null;
  const minutes = seconds.map((value) => round((value ?? 0) / 60, 1));
  return { z1: minutes[0]!, z2: minutes[1]!, z3: minutes[2]!, z4: minutes[3]!, z5: minutes[4]! };
}

export function zoneSecondsFromList(activity: Record<string, unknown>): (number | null)[] {
  return Array.from({ length: ZONE_COUNT }, (_, i) => asNumber(activity[`hrTimeInZone_${i + 1}`]));
}

export function zoneSecondsFromEndpoint(zones: unknown): (number | null)[] {
  const list = Array.isArray(zones) ? (zones as { zoneNumber?: unknown; secsInZone?: unknown }[]) : [];
  return Array.from({ length: ZONE_COUNT }, (_, i) => {
    const zone = list.find((entry) => entry.zoneNumber === i + 1);
    return zone ? asNumber(zone.secsInZone) : null;
  });
}
