import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GarminClient } from '../client';
import {
  getActivitiesSchema,
  getActivitiesByDateSchema,
  getActivitySchema,
  getActivityDetailsSchema,
  getProgressSummarySchema,
  type ActivityDetailLevel,
} from '../dtos';
import {
  DEFAULT_ACTIVITIES_LIMIT,
  DEFAULT_ACTIVITY_FULL_LIMIT,
  DEFAULT_ACTIVITY_SUMMARY_LIMIT,
} from '../constants/garmin-endpoints';
import {
  ACTIVITY_FULL_UNITS,
  ACTIVITY_SUMMARY_UNITS,
  isDive,
  nameActivityDetailSeries,
  paginate,
  summarizeActivity,
  withDiveLogNumber,
  type DiveLogNumbers,
  type RawActivity,
} from '../formatters';

const DIVE_NUMBER_NOTE =
  'diveNumber is the position of the dive in chronological order among all dives in the account, which is the number Garmin Dive shows. ' +
  'deviceDiveNumber is the counter stored by the watch in the FIT file; it can skip or repeat numbers and is only included when it differs.';

const ACTIVITY_SUMMARY_NOTE =
  'Default detail=summary returns per activity: activityId, name, type, startTimeLocal, durationMin (minutes). ' +
  'Dives add diveNumber, deviceDiveNumber, maxDepthM and avgDepthM (metres), minTempC (Celsius), gas (Air, EAN32, Tx 18/45), ' +
  'entry and exit coordinates ({lat, lon} or null when Garmin has no GPS fix) and locationName. ' +
  'Other activities add distanceKm, averageHR and start coordinates. ' +
  'detail=full returns raw Garmin objects where maxDepth/avgDepth are centimetres (2200 = 22.0 m), duration/bottomTime are seconds and surfaceInterval is milliseconds. ' +
  DIVE_NUMBER_NOTE;

function toText(data: unknown, pretty = true): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, pretty ? 2 : undefined) }] };
}

async function diveLogNumbersFor(client: GarminClient, activities: RawActivity[]): Promise<DiveLogNumbers> {
  return activities.some(isDive) ? client.getDiveLogNumbers() : new Map();
}

function formatActivities(activities: RawActivity[], logNumbers: DiveLogNumbers, detail: ActivityDetailLevel): unknown[] {
  return detail === 'full'
    ? activities.map((activity) => withDiveLogNumber(activity, logNumbers))
    : activities.map((activity) => summarizeActivity(activity, logNumbers));
}

export function registerActivityTools(server: McpServer, client: GarminClient): void {
  server.registerTool(
    'get_activities',
    {
      description: `Get recent activities, newest first, with pagination (start, limit). ${ACTIVITY_SUMMARY_NOTE}`,
      inputSchema: getActivitiesSchema.shape,
    },
    async ({ start, limit, activityType, detail }) => {
      const level = detail ?? 'summary';
      const data = await client.getActivities(start ?? 0, limit ?? DEFAULT_ACTIVITIES_LIMIT, activityType);
      const activities = Array.isArray(data) ? (data as RawActivity[]) : [];
      const logNumbers = await diveLogNumbersFor(client, activities);
      return toText(
        {
          units: level === 'full' ? ACTIVITY_FULL_UNITS : ACTIVITY_SUMMARY_UNITS,
          activities: formatActivities(activities, logNumbers, level),
        },
        false,
      );
    },
  );

  server.registerTool(
    'get_activities_by_date',
    {
      description:
        'Search activities within a date range, newest first, optionally filtered by activity type (running, cycling, diving, etc.). ' +
        'Paginated: the response has total, start, limit, returned and nextStart (null on the last page); pass nextStart as start to continue. ' +
        ACTIVITY_SUMMARY_NOTE,
      inputSchema: getActivitiesByDateSchema.shape,
    },
    async ({ startDate, endDate, activityType, detail, start, limit }) => {
      const level = detail ?? 'summary';
      const pageLimit = limit ?? (level === 'full' ? DEFAULT_ACTIVITY_FULL_LIMIT : DEFAULT_ACTIVITY_SUMMARY_LIMIT);
      const data = (await client.getActivitiesByDate(startDate, endDate, activityType)) as RawActivity[];
      const page = paginate(data, start ?? 0, pageLimit);
      const logNumbers = await diveLogNumbersFor(client, page.activities);
      return toText(
        {
          ...page,
          units: level === 'full' ? ACTIVITY_FULL_UNITS : ACTIVITY_SUMMARY_UNITS,
          activities: formatActivities(page.activities, logNumbers, level),
        },
        false,
      );
    },
  );

  server.registerTool(
    'get_last_activity',
    {
      description: 'Get the most recent activity',
    },
    async () => {
      const data = await client.getLastActivity();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'count_activities',
    {
      description: 'Get total number of activities',
    },
    async () => {
      const data = await client.countActivities();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity',
    {
      description:
        'Get summary data for a specific activity. In summaryDTO, maxDepth/averageDepth are metres, durations and surfaceInterval are seconds, temperatures Celsius. ' +
        `For dives, top-level diveNumber and deviceDiveNumber are added: ${DIVE_NUMBER_NOTE}`,
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = (await client.getActivity(activityId)) as RawActivity;
      const logNumbers = await diveLogNumbersFor(client, [data]);
      return toText(withDiveLogNumber(data, logNumbers));
    },
  );

  server.registerTool(
    'get_activity_details',
    {
      description:
        'Get activity time series (HR, depth, temperature, elevation, speed, cadence, power...). ' +
        'Default format=named returns {units, series, emptySeries}: series maps each metric name to an array with one value per sample, ' +
        'e.g. series.directDepth (metres, for dives), series.sumDuration (seconds from start), series.directTimestamp (epoch ms, GMT), series.directHeartRate (bpm). ' +
        'units gives the unit of each series; emptySeries lists metrics with no data. Values are rounded to 3 decimals. ' +
        'format=raw returns the Garmin response, whose metricDescriptors order changes between activities.',
      inputSchema: getActivityDetailsSchema.shape,
    },
    async ({ activityId, format }) => {
      const data = await client.getActivityDetails(activityId);
      if (format === 'raw') return toText(data);
      return toText(nameActivityDetailSeries(data as Parameters<typeof nameActivityDetailSeries>[0]), false);
    },
  );

  server.registerTool(
    'get_activity_splits',
    {
      description: 'Get per-km or per-mile split data for an activity',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivitySplits(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_weather',
    {
      description:
        'Get weather conditions during an activity: temperature, humidity, wind, condition',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityWeather(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_hr_zones',
    {
      description: 'Get time spent in each heart rate zone during an activity',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityHrZones(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_exercise_sets',
    {
      description:
        'Get exercise set details for strength training activities: reps, weight, duration per set',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityExerciseSets(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_types',
    {
      description: 'Get all available activity types (running, cycling, swimming, etc.)',
    },
    async () => {
      const data = await client.getActivityTypes();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_gear',
    {
      description: 'Get gear/equipment used during a specific activity',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityGear(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_typed_splits',
    {
      description: 'Get typed split data for an activity (e.g. active vs rest intervals)',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityTypedSplits(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_split_summaries',
    {
      description: 'Get split summary data for an activity with aggregate stats per split',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivitySplitSummaries(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_activity_power_in_timezones',
    {
      description: 'Get power time in zones for cycling/running power activities',
      inputSchema: getActivitySchema.shape,
    },
    async ({ activityId }) => {
      const data = await client.getActivityPowerInTimezones(activityId);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerTool(
    'get_progress_summary',
    {
      description:
        'Get fitness progress stats over a date range: distance, duration, or calories grouped by activity type',
      inputSchema: getProgressSummarySchema.shape,
    },
    async ({ startDate, endDate, metric }) => {
      const data = await client.getProgressSummary(startDate, endDate, metric ?? 'distance');
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      };
    },
  );
}
