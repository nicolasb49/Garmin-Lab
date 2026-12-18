# Garmin Connect Personal API coverage

Reviewed against the [official Swagger document](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) (OpenAPI 3.0.1, Personal API 1.0.0), [token instructions](https://developer.garmin.com/gc-developer-program/personal/personal-api/) and [FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) on 18 December 2026.

The client uses the global host `https://personal.connectapi.garmin.com` and does not follow redirects. The separate mainland China host is outside this installation's configuration. The token exchange uses `POST /personalapitoken-service/personal-api/personal-api-key/token` with the ApiKey authorization scheme. Data requests use GET and a bearer token. No Garmin web credentials or OAuth refresh token are required.

## Activity feeds

| Official GET path | How Garmin Lab uses it |
| --- | --- |
| `/activitylist-service/activities/search/activities` | Full index, offset `start`, requested `limit=99`, `excludeChildren=true`. Increment by actual page length until empty. Reject a page that makes no progress. |
| `/activity-service/activity/{activityId}` | Summary, measurements and split metadata |
| `/activity-service/activity/{activityId}/workouts` | Workouts performed during the activity |
| `/download-service/files/activity/{activityId}` | Original archive. Only FIT members are decoded, in memory, without extracting paths to disk. |
| `/activity-service/activity/activityTypes/simple` | Type catalog |

The download endpoint returns the original format. A recording with no FIT original may have summary metrics only. An exercise in the activity index is distinct from a wellness activity summary. The latter is kept out of training totals.

## Wellness and performance feeds

All dates are calendar dates in YYYY-MM-DD format. Window sizes below are local choices within the documented limits. The client stores raw payloads separately from the normalized daily measurements shown in the UI. Feed counts include empty windows.

| Official GET path | Request strategy |
| --- | --- |
| `/userprofile-service/userprofile/settings` | Account settings |
| `/biometric-service/heartRateZones/v2` | `generateDefaults=false`. Local training zones remain user-controlled. |
| `/usersummary-service/v2/dailysummaries` | Query `startDate`, `endDate`. At most 360 days |
| `/usersummary-service/usersummary/daily` | Query `calendarDate` for discovered measurement days |
| `/weight-service/weight/all/{startDate}/{endDate}` | All entries in windows up to 360 days |
| `/weight-service/weight/range/{startDate}/{endDate}` | 28 days, `includeAll=true` |
| `/goal-service/goal/user/effective/weightgoal/{startDate}/{endDate}` | Weight goals, 28 days |
| `/metrics-service/metrics/maxmet/daily/{startDate}/{endDate}` | 28 days, all available sports |
| `/fitnessage-service/fitnessage/v2/{calendarDate}` | `fullHistoryScan=true`. Step back before each available dated update. |
| `/hrv-service/hrv/daily/{fromDate}/{toDate}` | 28 days |
| `/hrv-service/hrv/{calendarDate}` | HRV samples where daily HRV is present |
| `/sleep-service/sleep/dailySleepSummariesByDate` | Query `startDate`, `endDate`, 28 days |
| `/sleep-service/sleep/dailySleep` | Query `date` for sleep days |
| `/usersummary-service/stats/hydration/daily/{startDate}/{endDate}` | 28 days |
| `/usersummary-service/stats/steps/daily/{startDate}/{endDate}` | 28 days |
| `/usersummary-service/stats/stress/daily/{startDate}/{endDate}` | 28 days |
| `/wellness-service/wellness/bodyBattery/reports/daily` | Query `startDate`, `endDate`, 28 days |
| `/wellness-service/wellness/dailyHeartRate` | Query `date` for detected HR days |
| `/wellness-service/wellness/daily/spo2acclimation/{calendarDate}` | Days with oxygen saturation readings |
| `/wellnessactivity-service/activity/summary/range/{fromDate}/{untilDate}` | 28 days |
| `/nutrition-service/food/logs/{date}` | Only when daily detail indicates consumed calories. Media disabled. |
| `/periodichealth-service/menstrualcycle/summary/{calendarDate}` | Check current tracking, then query measurement days when active |
| `/periodichealth-service/menstrualcycle/dayview/{calendarDate}` | If tracking is indicated, request the detailed view with `todayDate` and `includeAnalysis=true` |

No endpoint is assumed for training readiness, predictions, coaching advice, planning uploads or webhooks. The integration makes read-only data calls and uses local polling. The UI presents selected fields, not every raw response property.

## Verification scope

Local integration checks covered a real token, the complete returned activity index, original FIT downloads and CRC parsing, daily summary discovery, health backfill, HTTP 429 recovery, repeat synchronization and SQL integrity. A second scan used ascending order with pages of 25 and matched the stored activity IDs. No account data or API responses form part of this repository.

The API does not expose a single authoritative earliest wellness date or per-feed completeness manifest. An isolated reading outside the discovered history, a detail stream with no corresponding daily measurement, or historical tracking that is currently disabled may be undiscoverable by this strategy. The app does not infer unavailable fields. It cannot certify that Garmin exposes everything shown by every device or Garmin Connect screen.

Credential expiration, failed downloads, malformed FIT, multisport boundaries and duplicate-page protection use isolated tests. Conditional responses such as nutrition, cycle detail and pulse oximetry depend on account history. Availability and shape of every possible response, real key expiration, extended offline operation and a 24-hour continuous run were not independently verified. No authorization for AI processing is assumed.
