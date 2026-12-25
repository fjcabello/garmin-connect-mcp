import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GarminClient } from '../client';
import { dateParamSchema } from '../dtos';
import { omitLongSeries, summarizeSleep } from '../formatters';

export function registerSnapshotTools(server: McpServer, client: GarminClient): void {
  server.registerTool(
    'get_daily_health_snapshot',
    {
      description:
        'Get complete daily health snapshot in a single call: summary, heart rate, stress, body battery, sleep, HRV, respiration, SpO2, steps, floors, intensity minutes. Calls ~11 endpoints in parallel. Returns summaries: sleep as in get_sleep_data, and intraday series replaced by a note naming the tool that returns them. Use yesterday if today has no data yet',
      inputSchema: dateParamSchema.shape,
    },
    async ({ date }) => {
      const { sleep, ...rest } = await client.getDailyHealthSnapshot(date);
      const data = {
        ...(omitLongSeries(rest, 'call the single-metric tool (get_heart_rate, get_stress, get_steps_chart...) for it') as object),
        sleep: summarizeSleep(sleep),
      };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    },
  );
}
