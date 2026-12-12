import { describe, it, expect } from 'vitest';
import {
  analyzeDivePhases,
  detectHrSource,
  extractDiveSamples,
  resampleDiveSamples,
  zoneMinutesFromSeconds,
  zoneSecondsFromEndpoint,
  type DiveSample,
} from './dive-hr.formatter';

function sample(elapsedSec: number, depthM: number, heartRate: number | null, waterTempC = 22): DiveSample {
  return { elapsedSec, depthM, heartRate, waterTempC };
}

const profile: DiveSample[] = [
  sample(0, 0.2, 120, 28),
  sample(10, 5, 115),
  sample(20, 12, 110),
  sample(30, 18, 108),
  sample(40, 20, 100),
  sample(50, 19, 104),
  sample(60, 15, 106),
  sample(70, 16.5, 102),
  sample(80, 10, 107),
  sample(90, 8, 109),
  sample(100, 5, 96),
  sample(110, 4.5, 94),
  sample(120, 2, 112),
  sample(130, 0.1, 130, 27),
];

describe('extractDiveSamples', () => {
  it('reads metrics by name whatever their position', () => {
    const details = {
      metricDescriptors: [
        { metricsIndex: 3, key: 'sumElapsedDuration' },
        { metricsIndex: 0, key: 'directDepth' },
        { metricsIndex: 2, key: 'directHeartRate' },
        { metricsIndex: 1, key: 'directAirTemperature' },
      ],
      activityDetailMetrics: [{ metrics: [1.37, 25, 103, 0] }, { metrics: [1.71, 24, null, 2] }],
    };
    expect(extractDiveSamples(details)).toEqual([
      { elapsedSec: 0, depthM: 1.37, heartRate: 103, waterTempC: 25 },
      { elapsedSec: 2, depthM: 1.71, heartRate: null, waterTempC: 24 },
    ]);
  });

  it('falls back to timestamps when there is no elapsed duration', () => {
    const details = {
      metricDescriptors: [
        { metricsIndex: 0, key: 'directTimestamp' },
        { metricsIndex: 1, key: 'directDepth' },
      ],
      activityDetailMetrics: [{ metrics: [1783848647000, 1] }, { metrics: [1783848652000, 2] }],
    };
    expect(extractDiveSamples(details).map((s) => s.elapsedSec)).toEqual([0, 5]);
  });

  it('returns no samples for activities without details', () => {
    expect(extractDiveSamples({})).toEqual([]);
  });
});

describe('analyzeDivePhases', () => {
  it('splits a dive into descent, bottom, ascent and safety stop', () => {
    const { maxDepthM, phases } = analyzeDivePhases(profile);
    expect(maxDepthM).toBe(20);
    expect(phases.descent).toEqual({ durationSec: 20, avgHR: 113, minHR: 110, maxHR: 115, avgDepthM: 8.5 });
    expect(phases.bottom).toEqual({ durationSec: 40, avgHR: 104, minHR: 100, maxHR: 108, avgDepthM: 18.4 });
    expect(phases.safetyStop).toEqual({ durationSec: 20, avgHR: 95, minHR: 94, maxHR: 96, avgDepthM: 4.8 });
    expect(phases.ascent).toEqual({ durationSec: 30, avgHR: 109, minHR: 107, maxHR: 112, avgDepthM: 6.7 });
  });

  it('leaves out shallower excursions between bottom samples and the surface samples', () => {
    const { phases } = analyzeDivePhases(profile);
    const total = Object.values(phases).reduce((sum, phase) => sum + (phase?.durationSec ?? 0), 0);
    expect(total).toBe(110);
    expect(phases.bottom!.minHR).toBe(100);
    expect(phases.ascent!.maxHR).toBe(112);
  });

  it('weights averages by the time until the next sample', () => {
    const uneven = [sample(0, 2, 100), sample(1, 10, 100), sample(2, 10, 140), sample(32, 10, 100), sample(33, 0.5, 100)];
    expect(analyzeDivePhases(uneven).phases.bottom!.avgHR).toBe(138);
  });

  it('returns null phases without heart rate or without depth', () => {
    const noHr = profile.map((s) => ({ ...s, heartRate: null }));
    expect(analyzeDivePhases(noHr).phases.bottom).toMatchObject({ avgHR: null, minHR: null, maxHR: null });
    expect(analyzeDivePhases([])).toEqual({
      maxDepthM: null,
      phases: { descent: null, bottom: null, ascent: null, safetyStop: null },
    });
  });

  it('has no safety stop on a dive that never goes below 6 m', () => {
    const shallow = [sample(0, 1, 90), sample(10, 4, 90), sample(20, 5, 92), sample(30, 3, 95), sample(40, 0.2, 99)];
    const { phases } = analyzeDivePhases(shallow);
    expect(phases.safetyStop).toBeNull();
    expect(phases.bottom).not.toBeNull();
  });
});

describe('resampleDiveSamples', () => {
  it('averages samples in fixed windows and keeps the series aligned', () => {
    const series = resampleDiveSamples(profile, 30);
    expect(series.elapsedSec).toEqual([0, 30, 60, 90, 120]);
    expect(series.depthM).toEqual([5.73, 19, 13.83, 5.83, 1.05]);
    expect(series.heartRate).toEqual([115, 104, 105, 100, 121]);
    expect(series.waterTempC).toEqual([24, 22, 22, 22, 24.5]);
  });

  it('returns every sample with interval 0', () => {
    expect(resampleDiveSamples(profile, 0).elapsedSec).toHaveLength(profile.length);
  });

  it('skips empty windows', () => {
    const gappy = [sample(0, 1, 90), sample(45, 5, 95)];
    expect(resampleDiveSamples(gappy, 10).elapsedSec).toEqual([0, 40]);
  });
});

describe('detectHrSource', () => {
  it('detects strap, wrist or no heart rate', () => {
    const strap = [{ sourceType: 'ANTPLUS', antplusDeviceType: 'HEART_RATE' }];
    const power = [{ sourceType: 'ANTPLUS', antplusDeviceType: 'BIKE_POWER' }];
    expect(detectHrSource(true, strap)).toBe('strap');
    expect(detectHrSource(true, power)).toBe('wrist');
    expect(detectHrSource(true, null)).toBe('wrist');
    expect(detectHrSource(false, strap)).toBeNull();
  });
});

describe('heart rate zones', () => {
  it('converts seconds to minutes per zone', () => {
    expect(zoneMinutesFromSeconds([1881.002, 706, 30.998, 0, 0])).toEqual({ z1: 31.4, z2: 11.8, z3: 0.5, z4: 0, z5: 0 });
    expect(zoneMinutesFromSeconds([null, null, null, null, null])).toBeNull();
  });

  it('reads the hrTimeInZones endpoint by zone number', () => {
    const zones = [
      { zoneNumber: 2, secsInZone: 60 },
      { zoneNumber: 1, secsInZone: 120 },
    ];
    expect(zoneSecondsFromEndpoint(zones)).toEqual([120, 60, null, null, null]);
    expect(zoneSecondsFromEndpoint([])).toEqual([null, null, null, null, null]);
  });
});
