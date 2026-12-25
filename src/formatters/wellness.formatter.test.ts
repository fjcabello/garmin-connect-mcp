import { describe, it, expect } from 'vitest';
import { omitLongSeries, seriesStats, summarizeSleep } from './wellness.formatter';

const point = (value: number) => ({ startGMT: 1, value });

const night = {
  dailySleepDTO: { sleepTimeSeconds: 25000, sleepScores: { overall: { value: 70 } } },
  sleepLevels: [{ startGMT: '1', endGMT: '2', activityLevel: 1 }],
  sleepMovement: Array.from({ length: 500 }, () => ({ startGMT: '1', endGMT: '2', activityLevel: 0.5 })),
  sleepHeartRate: [point(50), point(60), point(55)],
  sleepStress: [point(10), point(-1), point(20)],
  sleepBodyBattery: [point(20), point(40)],
  hrvData: [point(30)],
  wellnessEpochRespirationDataDTOList: [{ startTimeGMT: 1, respirationValue: 14 }],
  wellnessEpochRespirationAveragesList: [{ respirationAverageValue: 14 }],
  sleepRestlessMoments: [point(1)],
  restingHeartRate: 52,
  avgOvernightHrv: 31,
};

describe('seriesStats', () => {
  it('ignores negatives and non-numbers', () => {
    expect(seriesStats([10, -1, 20, null, 'x'])).toEqual({ count: 2, min: 10, max: 20, avg: 15 });
    expect(seriesStats([-2, null])).toBeNull();
  });
});

describe('summarizeSleep', () => {
  it('keeps the summary and replaces series with stats', () => {
    const s = summarizeSleep(night) as Record<string, unknown>;
    expect(s.dailySleepDTO).toEqual(night.dailySleepDTO);
    expect(s.sleepLevels).toEqual(night.sleepLevels);
    expect(s.wellnessEpochRespirationAveragesList).toEqual(night.wellnessEpochRespirationAveragesList);
    expect(s.restingHeartRate).toBe(52);
    expect(s).not.toHaveProperty('sleepMovement');
    expect(s).not.toHaveProperty('sleepHeartRate');
    expect(s).not.toHaveProperty('sleepRestlessMoments');
    expect(s.overnightStats).toEqual({
      heartRate: { count: 3, min: 50, max: 60, avg: 55 },
      stress: { count: 2, min: 10, max: 20, avg: 15 },
      bodyBattery: { count: 2, min: 20, max: 40, avg: 30 },
      hrv: { count: 1, min: 30, max: 30, avg: 30 },
      respiration: { count: 1, min: 14, max: 14, avg: 14 },
    });
    expect(JSON.stringify(s).length).toBeLessThan(JSON.stringify(night).length / 5);
  });

  it('returns the series named in include', () => {
    const s = summarizeSleep(night, ['heartRate', 'movement']) as Record<string, unknown>;
    expect(s.sleepHeartRate).toEqual(night.sleepHeartRate);
    expect(s.sleepMovement).toHaveLength(500);
    expect(s).not.toHaveProperty('sleepStress');
  });

  it('passes through responses without dailySleepDTO', () => {
    const flat = { calendarDate: '2026-12-24', sleepTimeSeconds: 1 };
    expect(summarizeSleep(flat)).toBe(flat);
    expect(summarizeSleep(null)).toBeNull();
  });
});

describe('omitLongSeries', () => {
  it('replaces long arrays at any depth and keeps short ones', () => {
    const data = {
      avg: 40,
      stressValuesArray: Array.from({ length: 480 }, (_, i) => [i, 30]),
      nested: { hourly: [1, 2, 3], perMinute: Array.from({ length: 100 }, () => 1) },
    };
    expect(omitLongSeries(data, 'call get_stress')).toEqual({
      avg: 40,
      stressValuesArray: { omitted: '480-item series; call get_stress' },
      nested: { hourly: [1, 2, 3], perMinute: { omitted: '100-item series; call get_stress' } },
    });
  });
});
