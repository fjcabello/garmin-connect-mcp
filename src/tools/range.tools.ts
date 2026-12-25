import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GarminClient } from '../client';
import { dateRangeParamSchema } from '../dtos';
import { omitLongSeries, summarizeSleep } from '../formatters';

function perDay(
  days: { date: string; data: unknown }[],
  summarize: (data: unknown) => unknown,
): { date: string; data: unknown }[] {
  return days.map(({ date, data }) => ({ date, data: summarize(data) }));
}

export function registerRangeTools(server: McpServer, client: GarminClient): void {
  server.registerTool(
    'get_sleep_data_range',
    {
      description:
        'Get sleep data over a date range (day-by-day). Returns array of {date, data} records with the same summary as get_sleep_data (stages, score, duration, overnightStats); per-minute series are left out',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = perDay(await client.getSleepDataRange(startDate, endDate), (d) => summarizeSleep(d));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_hrv_range',
    {
      description:
        'Get HRV data over a date range (day-by-day). Returns array of {date, data} records; intraday series are replaced by a note (use the single-day tool for them)',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = perDay(await client.getHRVRange(startDate, endDate), (d) =>
        omitLongSeries(d, 'call get_hrv for that day'),
      );
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_stress_range',
    {
      description:
        'Get daily stress data over a date range (day-by-day). Returns array of {date, data} records; intraday series are replaced by a note (use the single-day tool for them)',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = perDay(await client.getStressRange(startDate, endDate), (d) =>
        omitLongSeries(d, 'call get_stress for that day'),
      );
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_spo2_range',
    {
      description:
        'Get SpO2 (blood oxygen) data over a date range (day-by-day). Returns array of {date, data} records; intraday series are replaced by a note (use the single-day tool for them)',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = perDay(await client.getSpO2Range(startDate, endDate), (d) =>
        omitLongSeries(d, 'call get_spo2 for that day'),
      );
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_respiration_range',
    {
      description:
        'Get respiration data over a date range (day-by-day). Returns array of {date, data} records; intraday series are replaced by a note (use the single-day tool for them)',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = perDay(await client.getRespirationRange(startDate, endDate), (d) =>
        omitLongSeries(d, 'call get_respiration for that day'),
      );
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_training_readiness_range',
    {
      description:
        'Get Training Readiness data over a date range (day-by-day). Returns array of {date, data} records',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = await client.getTrainingReadinessRange(startDate, endDate);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );

  server.registerTool(
    'get_vo2max_range',
    {
      description:
        'Get VO2 Max data over a date range (day-by-day). Returns array of {date, data} records',
      inputSchema: dateRangeParamSchema.shape,
    },
    async ({ startDate, endDate }) => {
      const data = await client.getVO2MaxRange(startDate, endDate);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );
}
