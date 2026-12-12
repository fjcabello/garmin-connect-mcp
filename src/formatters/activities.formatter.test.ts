import { describe, it, expect } from 'vitest';
import {
  buildDiveLogNumbers,
  describeDiveGases,
  formatGas,
  isDive,
  nameActivityDetailSeries,
  paginate,
  summarizeActivity,
  withDiveLogNumber,
  type RawActivity,
} from './activities.formatter';

const SINGLE_GAS = { typeId: 145, typeKey: 'single_gas_diving', parentTypeId: 144 };
const EAN33 = { waterType: 1, summarizedDiveGases: [{ heliumContent: 0, oxygenContent: 33, gasIndex: 0 }] };

function dive(overrides: RawActivity): RawActivity {
  return {
    activityType: SINGLE_GAS,
    duration: 2774.57,
    maxDepth: 2036.7,
    avgDepth: 1246.2,
    minTemperature: 21,
    summarizedDiveInfo: EAN33,
    ...overrides,
  };
}

const laNegra = dive({
  activityId: 23568551284,
  activityName: 'La negra - parque montgrini',
  startTimeLocal: '2026-07-12 11:30:47',
  startTimeGMT: '2026-07-12 09:30:47',
  diveNumber: 118,
  endLatitude: 42.067457903176546,
  endLongitude: 3.210365055128932,
  averageHR: 99,
  maxHR: 114,
  hrTimeInZone_1: 2152.484,
  hrTimeInZone_2: 9.09,
  hrTimeInZone_3: 0,
  hrTimeInZone_4: 0,
  hrTimeInZone_5: 0,
});

const ferranelles = dive({
  activityId: 23566900045,
  activityName: 'Las Ferranelles - islas medas',
  startTimeLocal: '2026-07-12 09:19:04',
  startTimeGMT: '2026-07-12 07:19:04',
  diveNumber: 116,
  startLatitude: 42.04159679822624,
  startLongitude: 3.2251709327101707,
  endLatitude: 42.041644575074315,
  endLongitude: 3.224935904145241,
  locationName: 'Torroella de Montgrí',
});

const biotopoAugust = dive({ activityId: 23910136270, startTimeGMT: '2026-08-09 09:55:50', diveNumber: 119 });
const biotopoLateAugust = dive({ activityId: 24170756163, startTimeGMT: '2026-08-30 10:06:20', diveNumber: 116 });
const delfin = dive({
  activityId: 24329787424,
  activityName: 'Medas - delfin',
  startTimeGMT: '2026-09-12 07:23:07',
  diveNumber: 118,
});

const run: RawActivity = {
  activityId: 1,
  activityName: 'Morning run',
  activityType: { typeId: 1, typeKey: 'running', parentTypeId: 17 },
  startTimeLocal: '2026-07-01 08:00:00',
  duration: 1800,
  distance: 5234.5,
  averageHR: 150,
  startLatitude: 41.1,
  startLongitude: 2.2,
};

describe('isDive', () => {
  it('detects dive types from the list and the single-activity response', () => {
    expect(isDive(laNegra)).toBe(true);
    expect(isDive({ activityTypeDTO: SINGLE_GAS })).toBe(true);
    expect(isDive({ activityType: { typeKey: 'diving', parentTypeId: 17 } })).toBe(true);
    expect(isDive({ activityType: { typeKey: 'gauge_diving' } })).toBe(true);
    expect(isDive(run)).toBe(false);
  });
});

describe('buildDiveLogNumbers', () => {
  it('numbers dives chronologically, ignoring the repeated watch counter', () => {
    const numbers = buildDiveLogNumbers([delfin, laNegra, biotopoLateAugust, ferranelles, biotopoAugust]);
    expect(numbers.get(ferranelles.activityId as number)).toBe(1);
    expect(numbers.get(laNegra.activityId as number)).toBe(2);
    expect(numbers.get(biotopoAugust.activityId as number)).toBe(3);
    expect(numbers.get(biotopoLateAugust.activityId as number)).toBe(4);
    expect(numbers.get(delfin.activityId as number)).toBe(5);
    expect(new Set(numbers.values()).size).toBe(5);
  });
});

describe('formatGas', () => {
  it('labels air, nitrox, oxygen and trimix', () => {
    expect(formatGas(21, 0)).toBe('Air');
    expect(formatGas(32, 0)).toBe('EAN32');
    expect(formatGas(100, 0)).toBe('O2');
    expect(formatGas(18, 45)).toBe('Tx 18/45');
  });

  it('joins several gases and returns null without gas info', () => {
    const multiGas = {
      summarizedDiveInfo: {
        summarizedDiveGases: [
          { oxygenContent: 21, heliumContent: 0 },
          { oxygenContent: 50, heliumContent: 0 },
        ],
      },
    };
    expect(describeDiveGases(multiGas)).toBe('Air, EAN50');
    expect(describeDiveGases({ summarizedDiveInfo: { summarizedDiveGases: [] } })).toBeNull();
    expect(describeDiveGases({})).toBeNull();
  });
});

describe('summarizeActivity', () => {
  const numbers = new Map([
    [ferranelles.activityId as number, 116],
    [laNegra.activityId as number, 114],
    [delfin.activityId as number, 118],
  ]);

  it('converts units, uses the log number and exposes the exit position when there is no entry fix', () => {
    expect(summarizeActivity(laNegra, numbers)).toEqual({
      activityId: 23568551284,
      name: 'La negra - parque montgrini',
      type: 'single_gas_diving',
      startTimeLocal: '2026-07-12 11:30:47',
      durationMin: 46.2,
      diveNumber: 114,
      deviceDiveNumber: 118,
      maxDepthM: 20.4,
      avgDepthM: 12.5,
      minTempC: 21,
      gas: 'EAN33',
      entry: null,
      exit: { lat: 42.067458, lon: 3.210365 },
      locationName: null,
      avgHR: 99,
      maxHR: 114,
      minHR: null,
      hrTimeInZoneMin: { z1: 35.9, z2: 0.2, z3: 0, z4: 0, z5: 0 },
      hrSource: null,
    });
  });

  it('omits deviceDiveNumber when it matches the log number', () => {
    const summary = summarizeActivity(ferranelles, numbers);
    expect(summary.diveNumber).toBe(116);
    expect(summary).not.toHaveProperty('deviceDiveNumber');
    expect(summary.entry).toEqual({ lat: 42.041597, lon: 3.225171 });
    expect(summary.locationName).toBe('Torroella de Montgrí');
  });

  it('falls back to the watch counter when the dive is not in the log', () => {
    expect(summarizeActivity(biotopoAugust, new Map()).diveNumber).toBe(119);
  });

  it('summarizes non-dive activities without dive fields', () => {
    expect(summarizeActivity(run, new Map())).toEqual({
      activityId: 1,
      name: 'Morning run',
      type: 'running',
      startTimeLocal: '2026-07-01 08:00:00',
      durationMin: 30,
      distanceKm: 5.23,
      avgHR: 150,
      start: { lat: 41.1, lon: 2.2 },
    });
  });
});

describe('summarizeActivity heart rate', () => {
  it('adds minHR, zones from the endpoint and the source from the per-activity extras', () => {
    const withoutListZones = dive({ activityId: 17321613830, averageHR: 85, maxHR: 134 });
    const extras = new Map([
      [
        17321613830,
        {
          minHR: 61,
          sensors: null,
          zones: [
            { zoneNumber: 1, secsInZone: 490 },
            { zoneNumber: 2, secsInZone: 493 },
            { zoneNumber: 3, secsInZone: 18 },
            { zoneNumber: 4, secsInZone: 0 },
            { zoneNumber: 5, secsInZone: 0 },
          ],
        },
      ],
    ]);
    expect(summarizeActivity(withoutListZones, new Map(), extras)).toMatchObject({
      avgHR: 85,
      maxHR: 134,
      minHR: 61,
      hrTimeInZoneMin: { z1: 8.2, z2: 8.2, z3: 0.3, z4: 0, z5: 0 },
      hrSource: 'wrist',
    });
  });

  it('prefers the list zones and detects a chest strap', () => {
    const strap = [{ manufacturer: 'GARMIN', sourceType: 'ANTPLUS', antplusDeviceType: 'HEART_RATE' }];
    const extras = new Map([[laNegra.activityId as number, { minHR: 85, sensors: strap, zones: undefined }]]);
    expect(summarizeActivity(laNegra, new Map(), extras)).toMatchObject({
      minHR: 85,
      hrTimeInZoneMin: { z1: 35.9, z2: 0.2, z3: 0, z4: 0, z5: 0 },
      hrSource: 'strap',
    });
  });

  it('returns null heart rate fields for dives without heart rate', () => {
    const manual = dive({ activityId: 16835144039, minTemperature: null });
    expect(summarizeActivity(manual, new Map())).toMatchObject({
      avgHR: null,
      maxHR: null,
      minHR: null,
      hrTimeInZoneMin: null,
      hrSource: null,
    });
  });
});

describe('withDiveLogNumber', () => {
  it('replaces diveNumber and keeps the watch counter in the full list objects', () => {
    const full = withDiveLogNumber(delfin, new Map([[delfin.activityId as number, 118]]));
    expect(full.diveNumber).toBe(118);
    expect(full.deviceDiveNumber).toBe(118);
    expect(full.maxDepth).toBe(2036.7);
  });

  it('reads the watch counter from metadataDTO in the single-activity response', () => {
    const single = { activityId: 23568551284, activityTypeDTO: SINGLE_GAS, metadataDTO: { diveNumber: 118 } };
    const result = withDiveLogNumber(single, new Map([[23568551284, 114]]));
    expect(result.diveNumber).toBe(114);
    expect(result.deviceDiveNumber).toBe(118);
  });

  it('leaves non-dive activities untouched', () => {
    expect(withDiveLogNumber(run, new Map())).toBe(run);
  });
});

describe('paginate', () => {
  const items = Array.from({ length: 136 }, (_, index) => index);

  it('returns the first page with the next offset', () => {
    const page = paginate(items, 0, 100);
    expect(page).toMatchObject({ total: 136, start: 0, limit: 100, returned: 100, nextStart: 100 });
    expect(page.activities[0]).toBe(0);
  });

  it('returns a null nextStart on the last page', () => {
    const page = paginate(items, 100, 100);
    expect(page).toMatchObject({ total: 136, returned: 36, nextStart: null });
    expect(page.activities[35]).toBe(135);
  });

  it('handles an offset past the end', () => {
    expect(paginate(items, 200, 10)).toMatchObject({ returned: 0, nextStart: null, activities: [] });
  });
});

describe('nameActivityDetailSeries', () => {
  const unit = (key: string) => ({ key });

  it('maps metrics by name regardless of descriptor order', () => {
    const first = nameActivityDetailSeries({
      activityId: 23568551284,
      metricDescriptors: [
        { metricsIndex: 0, key: 'sumElapsedDuration', unit: unit('second') },
        { metricsIndex: 1, key: 'directDepth', unit: unit('meter') },
        { metricsIndex: 2, key: 'directNdlTime', unit: unit('second') },
      ],
      activityDetailMetrics: [{ metrics: [0, 1.3700000047683716, null] }, { metrics: [5, 2.0000001, null] }],
    });
    const second = nameActivityDetailSeries({
      activityId: 24329787424,
      metricDescriptors: [
        { metricsIndex: 2, key: 'sumElapsedDuration', unit: unit('second') },
        { metricsIndex: 0, key: 'directNdlTime', unit: unit('second') },
        { metricsIndex: 1, key: 'directDepth', unit: unit('meter') },
      ],
      activityDetailMetrics: [{ metrics: [null, 1.3700000047683716, 0] }, { metrics: [null, 2.0000001, 5] }],
    });

    expect(first.series).toEqual({ sumElapsedDuration: [0, 5], directDepth: [1.37, 2] });
    expect(second.series).toEqual(first.series);
    expect(first.units).toEqual({ sumElapsedDuration: 'second', directDepth: 'meter' });
    expect(first.emptySeries).toEqual(['directNdlTime']);
    expect(first.measurementCount).toBe(2);
    expect(first).not.toHaveProperty('geoPolyline');
  });

  it('keeps the polyline when Garmin returns one', () => {
    const result = nameActivityDetailSeries({ metricDescriptors: [], activityDetailMetrics: [], geoPolylineDTO: { polyline: [] } });
    expect(result.geoPolyline).toEqual({ polyline: [] });
    expect(result.activityId).toBeNull();
  });
});
