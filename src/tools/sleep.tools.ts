import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GarminClient } from '../client';
import { z } from 'zod';
import { dateParamSchema } from '../dtos';
import { SLEEP_SERIES, summarizeSleep, type SleepSeriesName } from '../formatters';

const sleepSeriesNames = Object.keys(SLEEP_SERIES) as [SleepSeriesName, ...SleepSeriesName[]];

const sleepDataSchema = dateParamSchema.extend({
  include: z
    .array(z.enum(sleepSeriesNames))
    .optional()
    .describe(
      'Overnight series to return in full (each is a few thousand to 60k characters): ' +
        'heartRate, stress, bodyBattery, hrv, respiration, movement, restlessMoments. Omit for the summary only',
    ),
});

export function registerSleepTools(server: McpServer, client: GarminClient): void {
  server.registerTool(
    'get_sleep_data',
    {
      description:
        'Get sleep data for a single night: duration, sleep stages (deep, light, REM, awake) with their time segments (sleepLevels, activityLevel 0=deep 1=light 2=REM 3=awake), sleep score, bed/wake times, ' +
        'and overnightStats (count/min/max/avg of heart rate, stress, body battery, HRV and respiration during sleep). ' +
        'Per-minute series are left out unless named in include. For multiple nights use get_sleep_data_range; for everything use get_sleep_data_raw',
      inputSchema: sleepDataSchema.shape,
    },
    async ({ date, include }) => {
      const data = summarizeSleep(await client.getSleepData(date), include);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_sleep_data_raw',
    {
      description:
        'Get raw sleep data with every overnight series in full (heart rate, stress, body battery, HRV, respiration, per-minute movement). Large: ~100k characters per night; prefer get_sleep_data with include',
      inputSchema: dateParamSchema.shape,
    },
    async ({ date }) => {
      const data = await client.getSleepDataRaw(date);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );
}
