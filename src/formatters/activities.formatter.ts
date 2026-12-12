import {
  detectHrSource,
  zoneMinutesFromSeconds,
  zoneSecondsFromEndpoint,
  zoneSecondsFromList,
  type HrSource,
  type HrZoneMinutes,
} from './dive-hr.formatter';

export type RawActivity = Record<string, unknown>;

export type DiveHrExtras = {
  minHR: number | null;
  sensors: unknown;
  zones: unknown;
};

export type Coordinates = { lat: number; lon: number };

export type ActivitySummary = {
  activityId: number;
  name: string | null;
  type: string | null;
  startTimeLocal: string | null;
  durationMin: number | null;
  avgHR?: number | null;
  maxHR?: number | null;
  minHR?: number | null;
  hrTimeInZoneMin?: HrZoneMinutes | null;
  hrSource?: HrSource | null;
  distanceKm?: number | null;
  start?: Coordinates | null;
  diveNumber?: number | null;
  deviceDiveNumber?: number | null;
  maxDepthM?: number | null;
  avgDepthM?: number | null;
  minTempC?: number | null;
  gas?: string | null;
  entry?: Coordinates | null;
  exit?: Coordinates | null;
  locationName?: string | null;
};

export type ActivityPage<T> = {
  total: number;
  start: number;
  limit: number;
  returned: number;
  nextStart: number | null;
  units?: Record<string, string>;
  activities: T[];
};

export type DiveLogNumbers = Map<number, number>;

export const ACTIVITY_SUMMARY_UNITS: Record<string, string> = {
  durationMin: 'minutes',
  distanceKm: 'kilometres',
  maxDepthM: 'metres',
  avgDepthM: 'metres',
  minTempC: 'degrees Celsius',
  avgHR: 'beats per minute',
  maxHR: 'beats per minute',
  minHR: 'beats per minute',
  hrTimeInZoneMin: 'minutes in each heart rate zone (z1-z5)',
  coordinates: 'WGS84 decimal degrees',
  startTimeLocal: 'local time at the activity location',
};

export const ACTIVITY_FULL_UNITS: Record<string, string> = {
  maxDepth: 'centimetres',
  avgDepth: 'centimetres',
  duration: 'seconds',
  elapsedDuration: 'seconds',
  bottomTime: 'seconds',
  surfaceInterval: 'milliseconds',
  distance: 'metres',
  minTemperature: 'degrees Celsius',
  maxTemperature: 'degrees Celsius',
};

const DIVING_PARENT_TYPE_ID = 144;
const AIR_OXYGEN_PERCENT = 21;
const PURE_OXYGEN_PERCENT = 100;

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function round(value: number | null, decimals: number): number | null {
  if (value === null) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function activityTypeOf(activity: RawActivity): Record<string, unknown> | null {
  const type = activity.activityType ?? activity.activityTypeDTO;
  return type && typeof type === 'object' ? (type as Record<string, unknown>) : null;
}

export function isDive(activity: RawActivity): boolean {
  const type = activityTypeOf(activity);
  if (!type) return false;
  if (type.parentTypeId === DIVING_PARENT_TYPE_ID) return true;
  const key = asString(type.typeKey);
  return key === 'diving' || (key !== null && key.endsWith('_diving'));
}

function coordinates(lat: unknown, lon: unknown): Coordinates | null {
  const latitude = asNumber(lat);
  const longitude = asNumber(lon);
  if (latitude === null || longitude === null) return null;
  return { lat: round(latitude, 6)!, lon: round(longitude, 6)! };
}

export function formatGas(oxygenPercent: number, heliumPercent: number): string {
  if (heliumPercent > 0) return `Tx ${oxygenPercent}/${heliumPercent}`;
  if (oxygenPercent === AIR_OXYGEN_PERCENT) return 'Air';
  if (oxygenPercent === PURE_OXYGEN_PERCENT) return 'O2';
  return `EAN${oxygenPercent}`;
}

export function describeDiveGases(activity: RawActivity): string | null {
  const info = activity.summarizedDiveInfo as { summarizedDiveGases?: unknown } | undefined;
  const gases = Array.isArray(info?.summarizedDiveGases) ? info.summarizedDiveGases : [];
  const labels = gases
    .map((gas) => gas as { oxygenContent?: unknown; heliumContent?: unknown })
    .filter((gas) => asNumber(gas.oxygenContent) !== null)
    .map((gas) => formatGas(asNumber(gas.oxygenContent)!, asNumber(gas.heliumContent) ?? 0));
  return labels.length > 0 ? labels.join(', ') : null;
}

export function buildDiveLogNumbers(dives: RawActivity[]): DiveLogNumbers {
  const sorted = dives
    .filter((dive) => asNumber(dive.activityId) !== null)
    .sort((a, b) => {
      const byTime = String(a.startTimeGMT ?? '').localeCompare(String(b.startTimeGMT ?? ''));
      return byTime !== 0 ? byTime : asNumber(a.activityId)! - asNumber(b.activityId)!;
    });
  return new Map(sorted.map((dive, index) => [asNumber(dive.activityId)!, index + 1]));
}

function deviceDiveNumberOf(activity: RawActivity): number | null {
  const metadata = activity.metadataDTO as { diveNumber?: unknown } | undefined;
  return asNumber(activity.diveNumber) ?? asNumber(metadata?.diveNumber);
}

function resolveDiveNumber(activity: RawActivity, logNumbers: DiveLogNumbers): number | null {
  const id = asNumber(activity.activityId);
  return (id !== null ? logNumbers.get(id) : undefined) ?? deviceDiveNumberOf(activity);
}

export function hasHeartRate(activity: RawActivity): boolean {
  return asNumber(activity.averageHR) !== null || asNumber(activity.maxHR) !== null;
}

export function hasListHrZones(activity: RawActivity): boolean {
  return zoneSecondsFromList(activity).some((value) => value !== null);
}

function diveHrFields(activity: RawActivity, extras: DiveHrExtras | undefined): Partial<ActivitySummary> {
  const withHeartRate = hasHeartRate(activity);
  const zoneSeconds = hasListHrZones(activity) ? zoneSecondsFromList(activity) : zoneSecondsFromEndpoint(extras?.zones);
  return {
    avgHR: asNumber(activity.averageHR),
    maxHR: asNumber(activity.maxHR),
    minHR: withHeartRate ? (extras?.minHR ?? null) : null,
    hrTimeInZoneMin: withHeartRate ? zoneMinutesFromSeconds(zoneSeconds) : null,
    hrSource: withHeartRate && extras ? detectHrSource(true, extras.sensors) : null,
  };
}

export function summarizeActivity(
  activity: RawActivity,
  logNumbers: DiveLogNumbers,
  hrExtras: Map<number, DiveHrExtras> = new Map(),
): ActivitySummary {
  const durationSeconds = asNumber(activity.duration);
  const summary: ActivitySummary = {
    activityId: asNumber(activity.activityId)!,
    name: asString(activity.activityName),
    type: asString(activityTypeOf(activity)?.typeKey),
    startTimeLocal: asString(activity.startTimeLocal),
    durationMin: durationSeconds === null ? null : round(durationSeconds / 60, 1),
  };

  if (!isDive(activity)) {
    const distanceMeters = asNumber(activity.distance);
    summary.distanceKm = distanceMeters === null ? null : round(distanceMeters / 1000, 2);
    summary.avgHR = asNumber(activity.averageHR);
    summary.start = coordinates(activity.startLatitude, activity.startLongitude);
    return summary;
  }

  const deviceDiveNumber = deviceDiveNumberOf(activity);
  const diveNumber = resolveDiveNumber(activity, logNumbers);
  const maxDepthCm = asNumber(activity.maxDepth);
  const avgDepthCm = asNumber(activity.avgDepth);

  summary.diveNumber = diveNumber;
  if (deviceDiveNumber !== null && deviceDiveNumber !== diveNumber) summary.deviceDiveNumber = deviceDiveNumber;
  summary.maxDepthM = maxDepthCm === null ? null : round(maxDepthCm / 100, 1);
  summary.avgDepthM = avgDepthCm === null ? null : round(avgDepthCm / 100, 1);
  summary.minTempC = asNumber(activity.minTemperature);
  summary.gas = describeDiveGases(activity);
  summary.entry = coordinates(activity.startLatitude, activity.startLongitude);
  summary.exit = coordinates(activity.endLatitude, activity.endLongitude);
  summary.locationName = asString(activity.locationName);
  Object.assign(summary, diveHrFields(activity, hrExtras.get(summary.activityId)));
  return summary;
}

export function withDiveLogNumber(activity: RawActivity, logNumbers: DiveLogNumbers): RawActivity {
  if (!isDive(activity)) return activity;
  return {
    ...activity,
    diveNumber: resolveDiveNumber(activity, logNumbers),
    deviceDiveNumber: deviceDiveNumberOf(activity),
  };
}

export function paginate<T>(items: T[], start: number, limit: number): ActivityPage<T> {
  const activities = items.slice(start, start + limit);
  const end = start + activities.length;
  return {
    total: items.length,
    start,
    limit,
    returned: activities.length,
    nextStart: end < items.length ? end : null,
    activities,
  };
}

type MetricDescriptor = { metricsIndex: number; key: string; unit?: { key?: string } | null };

type ActivityDetailsResponse = {
  activityId?: number;
  measurementCount?: number;
  metricDescriptors?: MetricDescriptor[];
  activityDetailMetrics?: { metrics?: (number | null)[] }[];
  geoPolylineDTO?: unknown;
  [key: string]: unknown;
};

export type NamedActivityDetails = {
  activityId: number | null;
  measurementCount: number;
  units: Record<string, string | null>;
  series: Record<string, (number | null)[]>;
  emptySeries: string[];
  geoPolyline?: unknown;
};

const SERIES_DECIMALS = 3;

export function nameActivityDetailSeries(details: ActivityDetailsResponse): NamedActivityDetails {
  const descriptors = [...(details.metricDescriptors ?? [])].sort((a, b) => a.metricsIndex - b.metricsIndex);
  const rows = details.activityDetailMetrics ?? [];
  const units: Record<string, string | null> = {};
  const series: Record<string, (number | null)[]> = {};
  const emptySeries: string[] = [];

  for (const descriptor of descriptors) {
    const values = rows.map((row) => {
      const value = row.metrics?.[descriptor.metricsIndex];
      return typeof value === 'number' ? round(value, SERIES_DECIMALS) : null;
    });
    if (values.every((value) => value === null)) {
      emptySeries.push(descriptor.key);
      continue;
    }
    series[descriptor.key] = values;
    units[descriptor.key] = descriptor.unit?.key ?? null;
  }

  const result: NamedActivityDetails = {
    activityId: details.activityId ?? null,
    measurementCount: rows.length,
    units,
    series,
    emptySeries,
  };
  if (details.geoPolylineDTO) result.geoPolyline = details.geoPolylineDTO;
  return result;
}
