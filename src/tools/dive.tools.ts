import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GarminClient } from '../client';
import { getDiveHrProfileSchema, getDiveHrSummarySchema } from '../dtos';
import {
  DEFAULT_DIVE_HR_INTERVAL_SEC,
  DIVE_HR_FETCH_CONCURRENCY,
  DIVING_ACTIVITY_TYPE,
} from '../constants/garmin-endpoints';
import {
  BOTTOM_DEPTH_RATIO,
  DIVE_HR_UNITS,
  SAFETY_STOP_MAX_DEPTH_M,
  SAFETY_STOP_MIN_DEPTH_M,
  SURFACE_DEPTH_M,
  hasHeartRate,
  isDive,
  resampleDiveSamples,
  summarizeActivity,
  type RawActivity,
} from '../formatters';
import { mapWithConcurrency } from '../utils';

const PHASES_NOTE =
  `Phases: bottom = samples at or below ${BOTTOM_DEPTH_RATIO * 100}% of the maximum depth; ` +
  'descent = from the first sample under ' + `${SURFACE_DEPTH_M} m until the first bottom sample; ` +
  `safetyStop = samples between ${SAFETY_STOP_MIN_DEPTH_M} and ${SAFETY_STOP_MAX_DEPTH_M} m after the last time below ${SAFETY_STOP_MAX_DEPTH_M} m; ` +
  'ascent = everything else after the last bottom sample until surfacing (on multilevel dives it includes the shallower part of the dive). ' +
  'Samples shallower than the bottom threshold between the first and last bottom sample belong to no phase, and surface samples before and after the dive are excluded. ' +
  'Phase averages are weighted by time because Garmin samples are irregular.';

const SUMMARY_COLUMNS = [
  'activityId',
  'startTimeLocal',
  'name',
  'diveNumber',
  'maxDepthM',
  'avgDepthM',
  'durationMin',
  'minTempC',
  'gas',
  'avgHR',
  'maxHR',
  'bottomAvgHR',
] as const;

const SUMMARY_UNITS: Record<string, string> = {
  maxDepthM: 'metres',
  avgDepthM: 'metres',
  durationMin: 'minutes',
  minTempC: 'degrees Celsius',
  avgHR: 'beats per minute',
  maxHR: 'beats per minute',
  bottomAvgHR: 'beats per minute',
  startTimeLocal: 'local time at the dive site',
};

function toText(data: unknown): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

export function registerDiveTools(server: McpServer, client: GarminClient): void {
  server.registerTool(
    'get_dive_hr_profile',
    {
      description:
        'Heart rate along a dive together with depth and water temperature. ' +
        'Returns series {elapsedSec, depthM, heartRate, waterTempC}: parallel arrays, one value per point, aligned in time. ' +
        'Units: elapsedSec seconds since the start, depthM metres, heartRate beats per minute (bpm, lpm), waterTempC degrees Celsius (watch temperature sensor; it reads air temperature before entering the water). ' +
        `intervalSec (default ${DEFAULT_DIVE_HR_INTERVAL_SEC}) averages samples into fixed windows; 0 returns every raw sample. ` +
        'Also returns phases {descent, bottom, ascent, safetyStop}, each with durationSec, avgHR, minHR, maxHR (bpm) and avgDepthM (metres), computed from the raw samples, or null when the dive has no such phase. ' +
        PHASES_NOTE +
        ' hasHeartRate is false when the watch recorded no heart rate for the dive.',
      inputSchema: getDiveHrProfileSchema.shape,
    },
    async ({ activityId, intervalSec }) => {
      const interval = intervalSec ?? DEFAULT_DIVE_HR_INTERVAL_SEC;
      const samples = await client.getDiveSamples(activityId);
      const { maxDepthM, phases } = await client.getDivePhases(activityId);
      const series = resampleDiveSamples(samples, interval);
      return toText({
        activityId,
        hasHeartRate: samples.some((sample) => sample.heartRate !== null),
        units: DIVE_HR_UNITS,
        intervalSec: interval,
        rawSamples: samples.length,
        points: series.elapsedSec.length,
        maxDepthM,
        bottomThresholdM: maxDepthM === null ? null : Math.round(maxDepthM * BOTTOM_DEPTH_RATIO * 10) / 10,
        phases,
        series,
      });
    },
  );

  server.registerTool(
    'get_dive_hr_summary',
    {
      description:
        'One row per dive in a date range, oldest first, for heart rate trend analysis. ' +
        `Columnar response: columns lists the field names and each entry of rows holds the values in that order: ${SUMMARY_COLUMNS.join(', ')}. ` +
        'Units: maxDepthM/avgDepthM metres, durationMin minutes, minTempC degrees Celsius, avgHR/maxHR/bottomAvgHR beats per minute (bpm, lpm). ' +
        `bottomAvgHR is the time-weighted mean heart rate at or below ${BOTTOM_DEPTH_RATIO * 100}% of the maximum depth, computed from the dive time series. ` +
        'diveNumber is the position of the dive among all dives in the account, as in Garmin Dive. ' +
        'Heart rate values are null when the watch recorded none (manually added dives, or dives without wrist heart rate). ' +
        'failedActivityIds lists dives whose time series could not be read; their bottomAvgHR is null. ' +
        'The first call for a range fetches one time series per dive (about 0.5 s each, 4 at a time); results are cached while the server runs.',
      inputSchema: getDiveHrSummarySchema.shape,
    },
    async ({ startDate, endDate }) => {
      const activities = (await client.getActivitiesByDate(startDate, endDate, DIVING_ACTIVITY_TYPE)) as RawActivity[];
      const dives = activities.filter(isDive).reverse();
      const logNumbers = dives.length > 0 ? await client.getDiveLogNumbers() : new Map<number, number>();
      const failedActivityIds: number[] = [];

      const bottomHeartRates = await mapWithConcurrency(dives, DIVE_HR_FETCH_CONCURRENCY, async (dive) => {
        if (!hasHeartRate(dive)) return null;
        try {
          const { phases } = await client.getDivePhases(dive.activityId as number);
          return phases.bottom?.avgHR ?? null;
        } catch {
          failedActivityIds.push(dive.activityId as number);
          return null;
        }
      });

      const rows = dives.map((dive, i) => {
        const summary = summarizeActivity(dive, logNumbers);
        const values: Record<(typeof SUMMARY_COLUMNS)[number], unknown> = {
          activityId: summary.activityId,
          startTimeLocal: summary.startTimeLocal,
          name: summary.name,
          diveNumber: summary.diveNumber ?? null,
          maxDepthM: summary.maxDepthM ?? null,
          avgDepthM: summary.avgDepthM ?? null,
          durationMin: summary.durationMin,
          minTempC: summary.minTempC ?? null,
          gas: summary.gas ?? null,
          avgHR: summary.avgHR ?? null,
          maxHR: summary.maxHR ?? null,
          bottomAvgHR: bottomHeartRates[i],
        };
        return SUMMARY_COLUMNS.map((column) => values[column]);
      });

      return toText({
        total: rows.length,
        units: SUMMARY_UNITS,
        columns: SUMMARY_COLUMNS,
        rows,
        failedActivityIds,
      });
    },
  );
}
