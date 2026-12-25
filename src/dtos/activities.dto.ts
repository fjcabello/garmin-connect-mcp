import { z } from 'zod';
import { dateString, MAX_ACTIVITY_PAGE_LIMIT } from '../constants';

export type ActivityDetailLevel = 'summary' | 'full';

const activityDetailLevel = z
  .enum(['summary', 'full'])
  .default('summary')
  .optional()
  .describe(
    'summary (default): compact fields with converted units. full: raw Garmin objects (maxDepth/avgDepth in centimetres, durations in seconds)',
  );

export type GetActivitiesDto = {
  start?: number;
  limit?: number;
  activityType?: string;
  detail?: ActivityDetailLevel;
};

export const getActivitiesSchema = z.object({
  start: z
    .number()
    .min(0)
    .default(0)
    .optional()
    .describe('Pagination offset. Defaults to 0'),
  limit: z
    .number()
    .min(1)
    .max(100)
    .default(20)
    .optional()
    .describe('Number of activities to return (1-100). Defaults to 20'),
  activityType: z
    .string()
    .optional()
    .describe('Filter by activity type (e.g. running, cycling, swimming, diving)'),
  detail: activityDetailLevel,
});

export type GetActivitiesByDateDto = {
  startDate: string;
  endDate: string;
  activityType?: string;
  detail?: ActivityDetailLevel;
  start?: number;
  limit?: number;
};

export const getActivitiesByDateSchema = z.object({
  startDate: dateString.describe('Start date in YYYY-MM-DD format'),
  endDate: dateString.describe('End date in YYYY-MM-DD format'),
  activityType: z
    .string()
    .optional()
    .describe('Filter by activity type (e.g. running, cycling, swimming, diving)'),
  detail: activityDetailLevel,
  start: z
    .number()
    .int()
    .min(0)
    .default(0)
    .optional()
    .describe('Offset into the matching activities (newest first). Use nextStart from the previous response. Defaults to 0'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_ACTIVITY_PAGE_LIMIT)
    .optional()
    .describe(`Maximum activities to return (1-${MAX_ACTIVITY_PAGE_LIMIT}). Defaults to 100 for summary and 10 for full`),
});

export type GetActivityDto = {
  activityId: number;
};

export const getActivitySchema = z.object({
  activityId: z.number().positive().describe('The Garmin activity ID'),
});

export type GetActivityDetailsDto = {
  activityId: number;
  format?: 'named' | 'raw';
  includePolyline?: boolean;
};

export const getActivityDetailsSchema = z.object({
  activityId: z.number().positive().describe('The Garmin activity ID'),
  format: z
    .enum(['named', 'raw'])
    .default('named')
    .optional()
    .describe(
      'named (default): one array per metric keyed by metric name, e.g. series.directDepth. raw: Garmin response with positional metricDescriptors',
    ),
  includePolyline: z
    .boolean()
    .default(false)
    .optional()
    .describe('named format only: also return the GPS track (geoPolyline), which is often most of the response'),
});

export type GetProgressSummaryDto = {
  startDate: string;
  endDate: string;
  metric?: string;
};

export const getProgressSummarySchema = z.object({
  startDate: dateString.describe('Start date in YYYY-MM-DD format'),
  endDate: dateString.describe('End date in YYYY-MM-DD format'),
  metric: z
    .string()
    .default('distance')
    .optional()
    .describe('Metric to aggregate: distance, duration, calories. Defaults to distance'),
});
