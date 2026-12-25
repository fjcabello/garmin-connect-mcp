import readline from 'node:readline';
import { GarminClient, PersonalApiAuth } from './client';

// Calls every single-endpoint read method (range/snapshot tools are built from these) using only the Personal API (no connectapi fallback) and
// prints which ones work. Prints status only, never the data itself.

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    process.stderr.write(question);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
    rl.question('', (answer) => {
      rl.close();
      process.stderr.write('\n');
      resolve(answer.trim());
    });
  });
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0]!;
}

function describeError(error: unknown): string {
  const e = error as { response?: { status?: number }; message?: string };
  return e.response?.status ? `HTTP ${e.response.status}` : (e.message ?? String(error)).slice(0, 120);
}

// Field names (two levels), never values.
function shape(data: unknown, depth = 0): string {
  if (Array.isArray(data)) return `[${data.length}× ${data.length ? shape(data[0], depth) : ''}]`;
  if (data && typeof data === 'object') {
    const keys = Object.keys(data as object);
    if (depth >= 1) return `{${keys.slice(0, 25).join(',')}${keys.length > 25 ? ',…' : ''}}`;
    return `{${keys.slice(0, 40).map((k) => `${k}:${shape((data as Record<string, unknown>)[k], depth + 1)}`).join(', ')}}`;
  }
  return typeof data;
}

async function main(): Promise<void> {
  const key = process.env.GARMIN_PERSONAL_API_KEY || (await askHidden('Garmin Personal API key: '));
  if (!key) throw new Error('No key given');

  const c = new GarminClient('', '', { personalApiKey: key, legacyAuth: false });
  const yesterday = daysAgo(1);
  const weekAgo = daysAgo(7);

  let activityId = 0;
  let gearUuid = '';
  let deviceId = '';
  try {
    const acts = (await c.getActivities(0, 1)) as unknown;
    const first = Array.isArray(acts) ? acts[0] : (acts as { activities?: unknown[] })?.activities?.[0];
    activityId = Number((first as { activityId?: number })?.activityId ?? 0);
  } catch {
    // reported below
  }

  const probes: [string, () => Promise<unknown>][] = [
    ['getActivities', () => c.getActivities(0, 1)],
    ['getActivitiesByDate', () => c.getActivitiesByDate(weekAgo, yesterday)],
    ['countActivities', () => c.countActivities()],
    ['getActivityTypes', () => c.getActivityTypes()],
    ['getProgressSummary', () => c.getProgressSummary(weekAgo, yesterday)],
    ['getDailySummary', () => c.getDailySummary(yesterday)],
    ['getStepsChart', () => c.getStepsChart(yesterday)],
    ['getHeartRate', () => c.getHeartRate(yesterday)],
    ['getRestingHeartRate', () => c.getRestingHeartRate(yesterday)],
    ['getStress', () => c.getStress(yesterday)],
    ['getBodyBattery', () => c.getBodyBattery(weekAgo, yesterday)],
    ['getBodyBatteryEvents', () => c.getBodyBatteryEvents(yesterday)],
    ['getRespiration', () => c.getRespiration(yesterday)],
    ['getIntensityMinutes', () => c.getIntensityMinutes(yesterday)],
    ['getFloors', () => c.getFloors(yesterday)],
    ['getHydration', () => c.getHydration(yesterday)],
    ['getDailyEvents', () => c.getDailyEvents(yesterday)],
    ['getDailySteps', () => c.getDailySteps(weekAgo, yesterday)],
    ['getWeeklySteps', () => c.getWeeklySteps(yesterday, 4)],
    ['getWeeklyStress', () => c.getWeeklyStress(yesterday, 4)],
    ['getWeeklyIntensityMinutes', () => c.getWeeklyIntensityMinutes(weekAgo, yesterday)],
    ['getSleepData', () => c.getSleepData(yesterday)],
    ['getSleepDataRaw', () => c.getSleepDataRaw(yesterday)],
    ['getBodyComposition', () => c.getBodyComposition(weekAgo, yesterday)],
    ['getDailyWeighIns', () => c.getDailyWeighIns(yesterday)],
    ['getWeighIns', () => c.getWeighIns(weekAgo, yesterday)],
    ['getBloodPressure', () => c.getBloodPressure(weekAgo, yesterday)],
    ['getTrainingReadiness', () => c.getTrainingReadiness(yesterday)],
    ['getTrainingStatus', () => c.getTrainingStatus(yesterday)],
    ['getHRV', () => c.getHRV(yesterday)],
    ['getSpO2', () => c.getSpO2(yesterday)],
    ['getVO2Max', () => c.getVO2Max(yesterday)],
    ['getEnduranceScore', () => c.getEnduranceScore(weekAgo, yesterday)],
    ['getHillScore', () => c.getHillScore(weekAgo, yesterday)],
    ['getRacePredictions', () => c.getRacePredictions()],
    ['getFitnessAge', () => c.getFitnessAge(yesterday)],
    ['getPersonalRecords', () => c.getPersonalRecords()],
    ['getLactateThreshold', () => c.getLactateThreshold()],
    ['getCyclingFTP', () => c.getCyclingFTP()],
    ['getUserProfile', () => c.getUserProfile()],
    ['getUserSettings', () => c.getUserSettings()],
    [
      'getDevices',
      async () => {
        const d = (await c.getDevices()) as { deviceId?: number }[];
        deviceId = String(d?.[0]?.deviceId ?? '');
        return d;
      },
    ],
    ['getDeviceLastUsed', () => c.getDeviceLastUsed()],
    ['getPrimaryTrainingDevice', () => c.getPrimaryTrainingDevice()],
    [
      'getGear',
      async () => {
        const g = (await c.getGear()) as { uuid?: string }[];
        gearUuid = g?.[0]?.uuid ?? '';
        return g;
      },
    ],
    ['getGearDefaults', () => c.getGearDefaults()],
    ['getGoals', () => c.getGoals()],
    ['getEarnedBadges', () => c.getEarnedBadges()],
    ['getAvailableBadges', () => c.getAvailableBadges()],
    ['getAdhocChallenges', () => c.getAdhocChallenges()],
    ['getBadgeChallenges', () => c.getBadgeChallenges()],
    ['getInProgressVirtualChallenges', () => c.getInProgressVirtualChallenges()],
    ['getWorkouts', () => c.getWorkouts(0, 1)],
    ['getTrainingPlans', () => c.getTrainingPlans()],
    ['getMenstrualDataForDate', () => c.getMenstrualDataForDate(yesterday)],
    ['getLifestyleLoggingData', () => c.getLifestyleLoggingData(yesterday)],
  ];

  if (activityId) {
    probes.push(
      ['getActivity', () => c.getActivity(activityId)],
      ['getActivityDetails', () => c.getActivityDetails(activityId)],
      ['getActivitySplits', () => c.getActivitySplits(activityId)],
      ['getActivityTypedSplits', () => c.getActivityTypedSplits(activityId)],
      ['getActivitySplitSummaries', () => c.getActivitySplitSummaries(activityId)],
      ['getActivityWeather', () => c.getActivityWeather(activityId)],
      ['getActivityHrZones', () => c.getActivityHrZones(activityId)],
      ['getActivityPowerInTimezones', () => c.getActivityPowerInTimezones(activityId)],
      ['getActivityExerciseSets', () => c.getActivityExerciseSets(activityId)],
      ['getActivityGear', () => c.getActivityGear(activityId)],
    );
  }
  probes.push(
    ['getDeviceSettings', () => (deviceId ? c.getDeviceSettings(deviceId) : Promise.reject(new Error('no device')))],
    ['getGearStats', () => (gearUuid ? c.getGearStats(gearUuid) : Promise.reject(new Error('no gear')))],
  );

  // Official Personal API paths that may replace failing ones. Prints field names only.
  const auth = new PersonalApiAuth(key);
  const official = [
    `/sleep-service/sleep/dailySleep?date=${yesterday}`,
    `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${weekAgo}&endDate=${yesterday}`,
    `/usersummary-service/stats/stress/daily/${weekAgo}/${yesterday}`,
    `/usersummary-service/stats/hydration/daily/${weekAgo}/${yesterday}`,
    `/usersummary-service/v2/dailysummaries?startDate=${yesterday}&endDate=${yesterday}`,
    `/wellness-service/wellness/daily/spo2acclimation/${yesterday}`,
    `/hrv-service/hrv/daily/${weekAgo}/${yesterday}`,
    `/fitnessage-service/fitnessage/v2/${yesterday}`,
    `/userprofile-service/userprofile/settings`,
    `/biometric-service/heartRateZones/v2`,
    `/wellnessactivity-service/activity/summary/range/${weekAgo}/${yesterday}`,
    `/weight-service/weight/range/${weekAgo}/${yesterday}?includeAll=true`,
    `/goal-service/goal/user/effective/weightgoal/${weekAgo}/${yesterday}`,
    `/nutrition-service/food/logs/${yesterday}`,
    ...(activityId ? [`/activity-service/activity/${activityId}/workouts`] : []),
  ];
  for (const path of official) {
    try {
      const data = await auth.request<unknown>(path);
      console.log(`OK    ${path.split('?')[0]}  ${shape(data)}`);
    } catch (error) {
      console.log(`FAIL  ${path.split('?')[0]}: ${describeError(error)}`);
    }
  }
  console.log('');

  let ok = 0;
  for (const [name, run] of probes) {
    try {
      const data = await run();
      const empty = data == null || (Array.isArray(data) && data.length === 0) || data === '';
      console.log(`OK    ${name}${empty ? ' (empty)' : ''}`);
      ok++;
    } catch (error) {
      console.log(`FAIL  ${name}: ${describeError(error)}`);
    }
  }
  console.log(`\n${ok}/${probes.length} work with the Personal API alone`);
}

main().catch((error) => {
  console.error('Probe failed:', describeError(error));
  process.exit(1);
});
