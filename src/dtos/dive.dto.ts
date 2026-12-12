import { z } from 'zod';
import { dateString, DEFAULT_DIVE_HR_INTERVAL_SEC, MAX_DIVE_HR_INTERVAL_SEC } from '../constants';

export type GetDiveHrProfileDto = {
  activityId: number;
  intervalSec?: number;
};

export const getDiveHrProfileSchema = z.object({
  activityId: z.number().positive().describe('The Garmin activity ID of the dive'),
  intervalSec: z
    .number()
    .int()
    .min(0)
    .max(MAX_DIVE_HR_INTERVAL_SEC)
    .default(DEFAULT_DIVE_HR_INTERVAL_SEC)
    .optional()
    .describe(
      `Resampling interval in seconds: each point averages the samples in that window. 0 returns every recorded sample (irregular, 1-17 s apart). Defaults to ${DEFAULT_DIVE_HR_INTERVAL_SEC}`,
    ),
});

export type GetDiveHrSummaryDto = {
  startDate: string;
  endDate: string;
};

export const getDiveHrSummarySchema = z.object({
  startDate: dateString.describe('Start date in YYYY-MM-DD format'),
  endDate: dateString.describe('End date in YYYY-MM-DD format'),
});
