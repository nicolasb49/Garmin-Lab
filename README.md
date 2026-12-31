# Garmin Lab

A local training log, journal and season planner for one triathlete. Garmin Connect Personal API is the only external data source. Manual strength sessions, exercise edits, templates, journal entries and plans stay on this computer.

## Start

Use Python 3.11 or newer and a current Node.js LTS with pnpm (tested with Node 24 and pnpm 11) or npm. The first launch installs dependencies, builds the interface and creates an empty database. Subsequent launches reuse the local environment and build.

1. For a new installation, copy `.env.example` to `.env` **only if .env does not already exist**. Keep the file readable only by your user, for example with `chmod 600 .env`.
2. Create a key in [Garmin Connect](https://connect.garmin.com/app/settings/personalApiToken) and put the value after `GARMIN_API_KEY=` in the root `.env`. Use a text editor. Never paste the key into a terminal command, issue, commit or browser form in this app.
3. From the repository root, run

   ```sh
   ./start.sh
   ```

4. Open [Garmin Lab](http://127.0.0.1:8000). Leave the terminal running. Stop with Ctrl+C. On macOS, `Start Garmin Lab.command` launches the same script.

Garmin Lab only syncs while it runs. On macOS, `./start.sh autostart` starts it in the background now and at every login, without a terminal. Run `./start.sh` after an update to rebuild and restart it. `./start.sh autostart-off` stops it and removes the login item. Messages go to `private/server.log`.

You can plan, log strength and write journal entries without a key. To replace a key, edit the existing line and use **Settings → Sync now**. The backend rereads it on the next run. An environment variable of the same name is a fallback when the file has no such line. Keep using the same Garmin account. Switching owners in one database would mix histories.

## Daily use

Start with the question. Each one has one place to begin.

| Question | Start here |
| --- | --- |
| How are things right now, and how do my priorities look? | **Overview** |
| What changed, and what else happened around that date? | **Timeline** |
| Is my swimming, cycling, running or strength developing? | **Performance** |
| How do sleep, HRV and symptoms look? | **Recovery** |
| What did I do, and what is planned? | **Training** |
| How did a symptom change after training? Which measurements move together? | **Insights** |

| View | What you can do |
| --- | --- |
| Overview | One sentence names what is going well, what to keep an eye on and what lacks data. **Training and symptoms** lines up the last 14 days of ratings with every kind of training, and counts how often your main complaint was worse the day after each. **Recovery** draws the last 35 nights against your usual level. **Last 7 days** compares training with your usual week, and **Sports** gives each sport a verdict and the numbers behind it. Select a row for details. **Daily check-in** logs how you feel. **Log sets** appears when a Garmin strength workout from the last three days has no sets yet. Expand **Weekly overview** for distances, heart rate zones and an optional interpretation, or **Volume and recovery history** for longer ranges. |
| Timeline | Line up comparable efforts, training, recovery and symptoms by date. Tap a day to inspect it or drag across dates to compare any two periods. |
| Performance | Opens the sport of your highest sport-specific priority. Switch between **Swimming**, **Cycling**, **Running**, **Strength** and **Bricks**. In a sport, **Progress** shows a trend and training volume. Select a point to find its session. **Compare efforts** shows the individual observations and matching rules. **Weekly stats** includes calendar-week averages, totals and heart rate zones. **Bricks** compares your pace after a ride with your standalone runs. |
| Recovery | **Trends** charts recovery, symptoms and training exposure. Open **Rehab log** there to record treatment. **Daily check-in** logs wellbeing, fatigue, symptoms and notes together and shows the last 28 days as a grid with one row per day. Select a day to edit it. **Physio-Bericht** shows a physiotherapist the main complaint, its course and its response to training at a glance, in German and as a PDF. |
| Training | **Calendar** switches between month and week and totals each week. Phones start in week view. Select a date or **Plan workout** to set steps, minutes, repeats and targets. Expand **Season plan** to add races and training blocks. Select any plan to edit or delete it. **Activities** filters by name, discipline or local date. Open a session for key measurements, samples, laps, lengths and sets, or select two to compare. **Training review** compares training mix, consistency, zones and recovery across two matching blocks. |
| Insights | **Findings** shows symptom changes by kind of training, then observations and any emerging patterns or supported associations. **Explore** compares two measures under matching conditions. |
| Settings | Set the season focus by reordering training priorities. Set an optional freestyle target and the strength exercise to follow. Edit analysis areas, body regions and symptom choices. Set evidence requirements, restore hidden findings and manage feedback and recording. Set an optional cycling FTP override and five HR zone floors. Follow automatic estimates to cycling or swimming progress. Run a sync or expand the coverage, gap and feed details. |

**Ask about this** on Timeline, Recovery, Insights and the sport pages opens Ask Garmin Lab with the same dates and sport. Links and bookmarks from earlier versions still open.

The calendar displays plans separately from completed sessions. A scheduled workout never counts as completed training. Sport and threshold settings affect local calculations only. The application does not send workouts, notes or profile changes to Garmin.

Colours keep one meaning on every page. Each sport has its own colour, symptom ratings are rose and get stronger with the rating, body readings are slate and amber asks for a look. The app follows the light or dark setting of your device.

### Season focus

Open **Settings → Training priorities & tracking**. Your first priority is the season focus. Use the arrows to reorder goals. For each goal, choose an analysis area or keep **Automatic** for a suggestion based on English or German wording. A manual selection stays with the goal when you rename or move it. **Save preferences** updates the list across the app. You can also edit it from **Recovery**.

- **Overview** keeps symptoms, recovery and sports in separate blocks and lists the rows of each block in priority order. Goals sharing a measurement share its row, and recorded areas without a goal come last. Paused sports share one line below the others. Nothing scores a goal or estimates how close you are to recovery. See [Overview verdicts](#overview-verdicts).
- **Optional measures** set a continuous freestyle distance in metres, initially 1,000, and the strength exercise to follow. Leave the distance blank for no target. Both only choose what is shown.
- **Training review** lists sports in priority order. For a symptom or health focus, it opens the intensity and recovery section.
- **Symptoms and training** follows one complaint at a time. Each day lists what you trained next to that complaint’s ratings on the day before, the same day and the day after. Ratings before and after training stand next to the same day, for example **3/10 before 2 → after 5**. It opens on the complaint with the highest rating in the last 14 days. Filter by complaint and sport, or pick **No recorded training**. Strength sessions list working sets, the top weight and its change since you last did that exercise. **Not rated** is never a zero, and **Not yet** means tomorrow. The full history opens **Insights**. The same table covers one week in **Training review** and appears in German in the Physio-Bericht. Timing alone does not show a cause.
- **Insights** uses the order to rank findings within the same evidence category and to suggest a starting question in **Explore**. Priorities leave the measured values and evidence requirements unchanged.

On upgrade, an existing season focus moves to the top once. If it already matches a goal, that goal moves up with its assigned area. The old display name is removed. Training thresholds and previous goals are preserved.

### Personal insights

**Insights → Findings** starts with **Symptoms after training**. Choose a complaint to see how often it was worse, the same or better the day after training compared with the day before. Each square is one day. Both dates need a rating. A recorded zero counts. A day with several kinds of training counts for each of them, so the rows overlap, and each row says how many of its days had other training as well. **Rest days** counts only dates with a Garmin daily record and no session. Timing alone does not show cause.

Strength counts as **Lower body**, **Upper body** or **Full body** by the exercises in your locally saved working sets. A workout without a recognised exercise stays **Strength**. Overview and the Physio-Bericht use the same rule. Overview looks back 12 weeks, Insights over all history.

The counts cover your full history. Filter the dates below by sport, open a workout or inspect working sets and changes in top weight. A sport filter includes mixed days and keeps every session on a matching date. **Training review** keeps the table for the selected week and **Physio-Bericht** uses its own report dates.

**Period** and **Through** apply to observations, associations and Explore. They default to 12 weeks through yesterday, split into two 42-day windows.

- **Observations** compare sleep, overnight HRV and resting HR using the same paired weekday means as Training review. Other measures use medians on recorded dates. Expand a measure for its definition, matching conditions, date counts and middle 50%. Sparse evidence for an association does not hide a measured change.
- **Emerging patterns** list tentative relationships. Open one to see which stricter checks were missing.
- **Supported associations** require stable estimates in both windows, complete adjustments and a correction for all planned comparisons. These findings cannot establish cause and effect.

Open a finding to see the plot, linked activities, uncertainty and exclusions. Only categories with findings appear.

**Explore** lets you choose a predictor, outcome and time lag. For example, choose overnight HRV and swim pace, then pick a freestyle distance, pool length and rest group. Use a journal tag to restrict comparable efforts to the same equipment or workout type. Custom searches always stay exploratory.

**Settings → Evidence requirements** explains the checks and lets you change the default 24 paired dates and 60% coverage. Results describe associations within your log. They cannot establish causes, diagnose injuries, predict recovery or prescribe training. See [how Insights works](docs/insights.md) for the questions, calculations, evidence rules and limitations.

### Feedback and recording

- **Stop showing this** hides a finding. The question still counts in the correction for multiple comparisons. Use **Settings → Hidden questions → Show again** to restore it.
- **Settings → Saved feedback** lets you review and delete past ratings, notes and saved questions. If Ask cannot match a question, **Keep this question** saves it here.
- **Settings → Usage recording** controls local counts of views opened for at least five seconds and Ask outcomes. Recording omits question text. You can still keep an unanswered question when recording is off. **Delete ratings and counts** keeps your hidden questions and recording preference.

### Injury monitoring and recovery

1. Open **Recovery → Daily check-in**, or use the button on Overview. Choose a date, fill in any fields and select **Save check-in**. Tap a rating again to clear it. Clearing all fields and saving removes the entry.
2. Complaints you rated on at least two other days within four weeks are already listed. Tap 0–10 for each. They start blank and never show an earlier score. Choose **0 · None** only when you felt no symptoms. Unrated rows aren't saved.
3. **Before / after training** below a complaint is an optional extra. It opens two more scales for that complaint. Saved values show as one line, for example **before 2 → after 5**. Select it to edit them. The rating for the day stays the main value everywhere. Ratings around training stand next to it and only count for the day when the day itself has no rating.
4. Use **Add symptom** for anything else, including on rest days. The pencil on a row corrects the region, symptom or time of a saved rating and adds a note.
5. Open a workout and expand **Symptoms before and after** to rate just those two. This leaves the rating for the day, wellbeing, fatigue and notes alone. Ratings belong to the date, not to that workout.
6. In **Recovery → Trends**, expand **Rehab log** and choose **Log rehab**. The log opens automatically when the period has entries. Select one to edit it. Rehab adds no training time or load.

Open **Settings → Training priorities & tracking** or select the season focus below the Recovery heading. **Manage choices** also opens the controls for regions and symptoms. Renaming a label renames it throughout history. Deactivation hides it from new observations and keeps existing entries accessible. Create a new choice when its meaning changes.

#### Physio-Bericht

Open **Recovery → Physio-Bericht**. Choose **7 Tage**, **14 Tage** (default), **30 Tage** or **Gesamt** for all available history. **Bis einschließlich** sets the last local calendar date. **PDF herunterladen** downloads two landscape A5 pages: the overview in front and **Zum Nachschlagen** behind it. The report is generated locally. It includes region and symptom labels but leaves out notes, workout names and personal identifiers. Treat the downloaded file as private health data.

The overview answers a physiotherapist’s first questions about one main complaint:

- The report opens on the complaint that hurts most now: the highest latest rating from the last seven days, then the highest rating in the period. Pick another under **Beschwerde**. The PDF follows your choice.
- **Zuletzt** and **Höchster Wert** give the latest and the highest day rating with their dates. **Spürbar seit** is the first day of the current run of ratings above zero, and **davor** names the zero before it. After two weeks without a rating a new run begins. **mindestens seit** means no earlier zero was recorded. A complaint now at zero shows **Beschwerdefrei seit** instead.
- **Verlauf** compares the median of the last three days with the seven days before, as on Overview. It says **Besser** or **Schlechter** from a change of one point and **Offen** with fewer than two recent or five earlier ratings.
- The day table puts ratings right above the training minutes, for up to 30 days. A dashed field, or a dash in the PDF, was not rated. A zero was recorded as zero. A dot marks training without a recorded time.
- **Reaktion auf Training** compares the rating on the day after each kind of training with the day before it, over at least the last 28 days. **2 von 3 höher** means two of three comparable days ended higher. The counts are often small, and several sessions close together share the same days.
- **Belastung der letzten 7 Tage** compares recent training with your usual week, by the same rule as **Last 7 days** on Overview.

**Zum Nachschlagen** holds the rest. Expand it on screen or turn the PDF page:

- **Training** shows recorded time by sport. With more than five sports, four are listed individually, always including strength when present. A **≥** marks a partial sum. Rehab is separate.
- Expand the line under **Krafttraining** for each session’s date, focus and time. The focus uses the names of locally entered working exercises, including corrections to Garmin recordings. Recognized movements indicate **Oberkörper** or **Unterkörper**. Both together or a full-body label give **Gemischt**. Missing or unrecognized exercises alone give **Unklar**. Warm-ups, workout titles and notes do not influence this estimate.
- **Training vor stärkeren Beschwerden** uses an adjustable cutoff, initially 4/10. It lists training from the two previous calendar days, even across the start boundary, with the strength focus when known. Earlier sessions stay outside the training totals. The PDF lists up to three qualifying dates, highest rating first and most recent first for ties. Use **Weitere Tage anzeigen** to see the rest.
- **Beschwerden und Training** lists training days with the chosen complaint’s ratings before, on and after them. The PDF has room for an excerpt and follows the complaint and sport chosen on screen. **+ n weitere** counts what didn’t fit.
- **Erholung** shows averages for available readings. Changes compare rounded means for the two calendar halves when each has at least two readings. The second half gets any extra day. **Alle Werte**, on screen only, adds the most frequent complaints, the rating distribution and measurements per metric. A preceding activity counts once per two-day window, distinguishing strength focus where known. Timing alone cannot establish cause.

#### Reading the charts

**Recovery** opens with 12 calendar weeks and the complaint you currently rate highest. Choose 14 daily readings or 4–104 calendar weeks. Adjust **Through** to revisit earlier dates. Choose a metric and optional comparison. Both plots use the same dates with independent vertical scales. Select a chart date to see its symptom observations. Select a rating to open the corresponding daily check-in.

- **Self-reports** use wellbeing from 1 (very poor) to 5 (great), fatigue from 1 (none) to 5 (extreme) and symptom intensity from 0 to 10. The symptom chart shows the rating for the day per region and symptom. A weekly point averages these day ratings. All individual entries remain available.
- **Personal baselines** use the preceding 14 calendar days, excluding the day or week being compared. At least seven observed days are required for each metric independently. The dashed line shows that average. Weekly readings use available daily values. Weeks start Monday and the final week can be partial.
- **Training exposure** sums recorded and manual time or available load for the selected sport. The sport filter leaves general health and symptom readings unchanged. Calculated HR zone load reuses the configured zone calculation. Garmin load is a separate estimate. Missing sensor data contributes no estimate. Session coverage appears with the chart. Time and load use totals, without a daily-average reference line.
- **Garmin** supplies sleep duration, sleep score, overnight HRV, resting heart rate, Body Battery and bodyweight when available. Sleep score represents Garmin's sleep quality estimate.

These are personal observations for reviewing patterns and discussing them with a healthcare professional. Timing alone cannot establish cause. Garmin Lab makes no diagnosis, recovery prediction, clearance decision or universal readiness score.

### After a workout

- **With a Garmin strength recording**, open the activity and choose **Log exercises**. Check any imported sets, correct the list and save. **Garmin + local sets** uses the recording's timing and sensors and your complete set list. Expand **Original Garmin recording and intervals** to see the original data. **Restore Garmin sets** removes the override and keeps your journal.
- **Strength → Workouts to complete** lists Garmin workouts with a single incomplete set, or with sets that lack an exercise name, across all dates. A missing exercise name or rep count, or a one-set summary without set details, leaves the lifting totals unknown. The workout still counts for frequency, duration and recorded heart rate. Choose **Log exercises** to complete that recording. The editor starts with any recorded sets and can reuse a previous workout or template. An identified single set with reps and any explicitly logged local workout still count normally.
- **Without a recording**, choose **Log strength** in Strength, Activities or Calendar. Enter the local start and duration in minutes. Save to add a completed **Manual** session. Open it again to edit or delete it. Deleting a manual workout also deletes its exercises and journal.
- **For any sport**, open the activity and expand **Training journal**. Notes, session RPE from 1 to 10, feedback and comma-separated tags are all optional. Use **Save journal** to update the entry. Clear every field and save to remove it. In a comparison, select the session first.
- **For pool swims**, open **Training journal → Swim pace trends** to exclude an easy session or individual sets, for example repeats with fins. Only eligible sets appear. Tick the sets to skip and choose **Save journal**. Reopen the session in **Activities** and clear the ticks to restore them. The exclusions apply to pace and stroke-count comparisons in Overview, Progress, Compare efforts and Insights. Excluded sets are also ineligible for CSS. The recording, weekly stats, volume and longest set still include the swim.

If Garmin recorded strength on that date, choose the matching recording or explicitly log a separate session. Two strength sessions cannot be entered manually with the same start minute. If a recording arrives later, open the manual workout and choose **Link to** for the matching unedited recording on the same day. Until you link them they remain separate sessions. Linking keeps Garmin's name and time, moves your sets and any journal, and removes the separate manual session. If both have journals, combine your notes and clear one before linking.

### Faster strength entry

An empty exercise list offers **Repeat …** with your latest workout of up to three kinds. Workouts that share at least half of their exercises count as the same kind, and a similar template provides the name. Each exercise then shows its sets in one line. Select only the ones that were different, change them and save. Nothing is recorded until you save. Effort ratings and notes are not copied. Exercises with missing or invalid values stay open.

Choose an exercise from the suggestions or type a new name. The library includes saved workouts and templates. **Use sets** copies the last recorded weights and reps. **Add set** repeats the previous reps and load. Enter external weight in kilograms, select **BW** for bodyweight or leave the load blank if unknown. Use **…** to mark warm-ups or record either set RPE (1–10) or repetitions in reserve (RIR, 0–10). Exercise notes belong to that exercise.

Use **Save as template** to keep an exercise list, including loads, reps, warm-ups and exercise notes. Choose it at the top of the editor and expand **Manage template** to update, copy or delete it. Alternatively choose **Previous workouts** or **Duplicate** in an activity. Previous workouts omit notes. Neither path copies actual effort ratings or journals. Templates alone never count as training.

**Strength → Progress** groups exercises by name, ignoring case, underscores and extra spaces. Use consistent names for distinct variants. Select a measure to see history and open **Personal records** for the heaviest recorded set, most bodyweight reps in a set and highest eligible estimate for that exercise. Each record links to the activity. **Weight at fixed reps** compares loads for one rep count. **Compare efforts → Fixed reps** shows the individual sets.

- Working sets and reps exclude marked warm-ups. Bodyweight contributes to both but adds no external load. Volume sums kg × reps. An unknown external load or rep count makes that total unavailable. Period and weekly volume sum sessions with usable totals. A session with only bodyweight work has no external volume.
- Estimated 1RM uses the [Epley formula](https://www.rcp.ac.uk/media/j1llw4ul/pr_faqs_v51_aug_2025.pdf#page=18), weight × (1 + reps / 30). Garmin Lab limits estimates to weighted working sets of 2–10 reps rated RPE 9–10 or RIR 0–1. Session RPE is independent. Estimates are displayed separately from actual lifts.

## Synchronization

The backend runs one sync at startup and every hour while the application is open. Manual sync runs the same code and refreshes the recent wellness window immediately. Concurrent runs are rejected. Closing the app stops automatic work. Successful records and windows are durable checkpoints.

- Token exchange uses the [official Personal API instructions](https://developer.garmin.com/gc-developer-program/personal/personal-api/). A server-side POST obtains a bearer token. Tokens stay in memory for the run, renew after 23 hours, and renew once on HTTP 401. Garmin's [FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) explains expiration and key replacement.
- Every run pages the entire activity index to catch historical edits and late uploads. Only new, changed, failed or 30-day-old entries fetch details, performed workouts and originals. The API has no documented modification cursor. An edit invisible in the list can therefore take up to 30 days to refresh. Local history is retained if an activity disappears from the remote index.
- Garmin activity ID is the unique source key. Multisport parents produce distinct FIT sessions, excluding duplicate child summaries. A changed recording replaces its sessions in one transaction. Compressed originals, Garmin JSON and normalized sessions stay in SQLite. FIT CRC checks run before normalization. Unavailable or unreadable files retain a visible summary and a status. A corrupt refresh preserves a previously valid recording.
- Daily summary and weight discovery scan from the FIT epoch through the local current date in windows of at most 360 days. Other ranges start at the earliest discovered activity or health day, covering at least the last 28 days. The app revisits windows touching the last seven days hourly and older windows every 30 days. Date-specific detail requests depend on evidence in the daily feeds. The [endpoint inventory](docs/garmin.md) lists the exact routes, conditions and limits.
- Failures during one import are recorded in Settings. Network failures, HTTP 408, 425, 429 and server errors have bounded retries, honoring Retry-After or using exponential backoff. Persistent authorization and rate-limit failures stop the run. Check the key or network and retry. Earlier successful commits survive. A feed check can succeed with an empty response.
- Settings distinguishes activity count from session count, original FIT coverage, normalized health days, missing HR streams, errors and history boundaries. A gap may indicate an unworn device, a missing sensor, unavailable data, or an import failure. The app does not infer a rest day or a zero measurement from missing data.

## Interpreting the numbers

- **Recorded** values come from Garmin summaries and FIT samples. Movement and heart-rate charts use recorded samples. Time is elapsed from the start of the FIT session. Running cadence converts cycles to steps when derived from FIT. Timer time is preferred, with elapsed time as a fallback. The activity's Garmin local start date assigns it to a calendar day. **Weekly stats** uses Monday weeks including the current partial week. Training review uses complete days only.
- **Calculated** weekly volume sums available durations and distances. Running pace uses timer time per km. Swimming uses active time per 100 m. Weekly pace divides the sum of those times by the sum of the corresponding distances, including only sessions with both values. Cycling speed uses the inverse ratio in km/h. Session means for HR and power are duration-weighted for weekly trends. Health series average only available daily observations. Garmin's generic VO₂ max series appears under running and its cycling series under cycling.
- **Threshold ratios** use the cycling FTP estimate at the time of the ride or the manual override, and the CSS reference in force on the swim date. Cycling power / FTP is average watts divided by the applicable FTP. Swim speed / CSS is CSS pace divided by recorded active pace. Ratios are percentages. These comparisons do not account for terrain, current, drafting or intermittent work. CSS changes take effect on the local calculation date. Older swims with no dated reference have no ratio.
- **Zone load** is a local Edwards-style estimate in arbitrary units. For each adjacent pair of unique FIT timestamps, credit the first valid HR reading for up to the next reading or session end. Ignore gaps longer than 10 seconds, HR outside 30–240 bpm and time stopped by timer events. Without timer events, pauses cannot be identified precisely. Each zone includes its lower bound. Multiply active minutes in zones 1–5 by 1–5 and sum. Below Z1 adds no load. The customizable boundaries differ from fixed maximum-HR percentages. See [training load methods and limitations](https://pmc.ncbi.nlm.nih.gov/articles/PMC12418198/). Sensor gaps lower the estimate. HR can lag intervals and does not capture strength or mechanical stress well.
- **Garmin estimates** include Garmin load, training effect, sleep, Body Battery and VO₂ max. They are distinct from the local load scale. Recovery measures apply to the whole athlete. No composite readiness score, medical conclusion or training prescription is inferred.

### Reading a chart

On the cycling, running and strength **Progress** pages, dashed horizontal lines show each period’s median. Shading covers the middle 50% of matching daily values in that period. It appears once there are three matching days. Swimming keeps the medians and quartiles under **Matching rules and observations**. The band describes the spread of your readings. It does not measure statistical confidence.

**Best day** highlights a daily median within the visible range. The gold marker and source link identify the best individual matching effort in your full log for fixed-distance runs, timed cycling power and eligible lifts. Swimming lists exact set records in **Performance by distance**. The marker appears when the effort falls inside the chart. Estimates and actual lifts remain separate. Open **View evidence** for the contributing sessions, dates, ranges, coverage and limitations. Training volume lists weekly totals and highlights the highest complete week.

### Timeline

Use **See in timeline** to follow a specific benchmark from Progress, or open **Timeline** and choose a sport and effort. **Through** moves the end of the range. **Metrics** controls individual rows, including heart rate zones 4–5, sleep, HRV, fatigue, wellbeing, rehab and individual symptoms. Choose all training or just the selected sport for training time and zone minutes. Recovery and the daily log always cover all sports.

- Hover to read across rows. Tap or click to pin a date and open its workouts, journal or check-in. With the chart focused, use arrow keys to move one day and Page Up or Page Down to move a week. Each row has its own scale. Missing measurements stay blank.
- Select a race flag or training block to open the plan. Grey bars mark at least three consecutive observed days without a recorded workout across all sports. A missing date breaks the sequence. Journal and rehab markers open local entries.
- Drag in either direction or use the **Compare periods** dates. The selected dates are compared with the immediately preceding period of equal length. Set **Earlier period starts** to compare with a different non-overlapping period, including dates outside the chart. **Zoom to selection** magnifies the selected dates. **Full range** keeps the comparison and **Reset comparison** returns to the original halves.
- Recovery pairs the first Monday of each period, then the second Monday, and so on for each weekday. Changes require pairs on at least 75% of days. Training time changes require full coverage and known durations. The summary describes what changed together without inferring a cause. All explanations are generated locally from the measured values.

### Brick analysis

Open **Brick analysis** and choose **Around 90 min at 80% FTP** for rides lasting 75–105 minutes at 75–85% of pre-ride FTP. Adjust the dates, ride duration, intensity, transition or run distance to explore other sessions. Select a chart point or an individual brick to inspect both activities, the ride behind the FTP estimate, and the standalone runs for each comparison.

- **Detection** pairs consecutive bike and run legs in a multisport recording, skipping transition legs. Separate recordings need a known gap of 0–30 minutes from the elapsed ride finish, including pauses. Longer or uncertain gaps up to three hours appear for review. **Link sessions** lets you choose an available ride within 24 hours. An unknown finish leaves the transition blank. Confirm, exclude or reset a pair locally. A ride can count only once.
- **Brick penalty** is your running pace in seconds per km minus your usual pace at a similar heart rate. Positive means slower. Each reference needs three distinct standalone dates in the preceding 84 days, even if those dates precede the selected period. Runs must match the type and climb category, plus the same 10 °C band if enabled. Multisport runs, excluded or pending pairs and runs within three hours of prior training are ineligible.
- **Steady running** uses five-minute blocks after minute ten, near level outdoors. We choose the 5 bpm band with the most matching dates. Heart rate at a similar pace uses the same method with 10 s/km bands. Opening splits compare the same kilometre up to km 10, regardless of heart rate, stopping at the first pause or unreliable section.
- **Ride intensity** uses time-weighted watts including zeros, with at least 90% timer coverage. FTP is 95% of the best continuous 20-minute power from earlier completed rides in the trailing 90-day window. This excludes the brick ride and the current manual override. Missing power or FTP leaves intensity blank. Those bricks remain available with the intensity filter cleared.
- **Season changes** compare the median paired difference in each half of the selected period. Each date counts once. A typical result requires three matched brick days and a change requires three per half. Until then, individual results and available splits still appear. Differences can reflect route, conditions or workout intent.

### Overview verdicts

Each verdict follows a fixed rule. These are practical cutoffs without clinical calibration. They describe your log and never give an overall score or a training recommendation.

| Row | Rule |
| --- | --- |
| Sports | Compare the matched benchmark from the last six weeks with the six before, under the coverage rules in [Performance comparisons](#performance-comparisons). **Improving** and **Slower** or **Lower** need a change of at least 3% that also leaves the middle half of the earlier days. Anything smaller is **Steady**. **Back in training** marks a return after at least 14 days off that has no such comparison yet. **Paused** means no session for 28 days. Football counts sessions only. |
| Running, Cycling | Compare the pace or power at one heart rate instead of a single benchmark, see [Same heart rate](#same-heart-rate). Within six weeks after a break of at least 14 days, the comparison is with the six weeks before the break. **Rebuilding** means still below that level by the same 3% rule. Without a steady outdoor run or a steady ride with power, the row shows the best matched benchmark like the other sports. |
| Swimming | Show the matched benchmark and, below it, freestyle sets at the same heart rate. Once those have enough days, they decide the verdict, because a faster swim can simply be a harder one. |
| Recovery | Compare the mean of seven nights with the 28 before, with at least 5 and 21 readings. Your latest wellbeing and fatigue ratings from today or yesterday stand next to them. A measure stands out once it shifts by one standard deviation of those 28 nights in the less favourable direction: shorter sleep, lower HRV or higher resting HR. High fatigue (4 or 5) or poor wellbeing (1 or 2) counts as one more sign. A shifted measure alone gives **One change**, two signs or more **Keep an eye on**. A poor rating next to three usual measures gives **Mixed signals**. **Usual range** requires all three measures, no poor rating and no unusual last night. |
| Last night | Compare breathing rate, time awake, sleep stress, HRV and resting HR with the 28 dates before, with at least 21 readings each. A line appears only when two or more move at least 1.5 standard deviations in the less favourable direction. Breathing uses a deviation of at least one breath, because Garmin rounds it. It counts as one more sign for Recovery and is absent until today’s sleep has synced. |
| Symptoms | Compare the median of three days with the seven before, with at least 2 and 5 ratings. A latest rating or median of 3 or more, or a rise of at least one point, gives **Keep an eye on**, even when nothing changed. A drop of at least one point below that level gives **Better**. Complaints without a rating for a week leave the list. |

Seven-night and three-day windows include today once it has a reading. **Too early** means too few comparable days. An unrated day is never a zero.

### Last 7 days

Overview compares running, cycling and swimming distances and upper- and lower-body working sets separately. The seven days end today if a session is logged today, otherwise yesterday. Each bar is the total of those seven days and the grey band behind it is your usual range. Expand a row to check its sessions.

The usual range is the middle 50% of the previous eight non-overlapping weeks. Weeks off count too, so it stays low for a while after a break. At least four complete weeks are needed. Each day needs a Garmin daily record or a session, and each relevant session needs its distance or full set list. A complete week without that sport counts as zero. **At least** marks a partial current total. Strength sets need an exercise name, otherwise that week stays incomplete. Warm-ups and exercises without a clear upper- or lower-body match are excluded throughout.

The latest run is compared with the longest run in the preceding 30 calendar days, excluding runs on the same date.

### Weekly overview

**Overview → Weekly overview** starts on Monday and includes today’s sessions so far. Expand it to choose a week. The arrows and week menu change the numbers and interpretation together. Select the dates to open that week in Calendar. The period selector under **Volume and recovery history** controls the longer comparisons.

- **Training by sport** shows sessions, recorded time and kilometres. The change column compares distance for swimming, cycling and running, and time for strength and other sports. A week in progress uses the same weekdays of the previous week. Missing dates hide changes. Missing times or distances hide only the affected comparisons.
- **Heart rate zones** initially cover swimming, cycling and running together. Filter by one of those sports or choose **All sports** to include strength and other activities. On narrow screens, expand **Zone details** to see each zone. Shares use measured heart rate time, including time below Z1. The coverage line compares that time with the selected sessions’ duration.
- **Weekly interpretation** compares this week so far with the same weekdays last week. It runs when you expand it and stays out of the archive, including on Sunday. Use **Update interpretation** after a sync. For completed weeks, **Saved** in the menu marks existing reviews. Open one to read it or choose **Prepare weekly review** for a week with records and no review. The numbers always reflect the current log. A saved interpretation reflects its timestamp until you refresh it.
- Expand **12-week trends** for total training time and three distance charts, each with its own scale. Hover or tap a bar to read all four values for that week. With a bar focused, use the left and right arrow keys. Stripes indicate a week in progress or incomplete records. A dash means no data. Earlier weeks show full Monday–Sunday totals.
- **Training review** opens a longer comparison ending on the selected Sunday. For the current week it ends yesterday, the last complete day.

### Performance comparisons

Performance comparisons default to the 12 weeks ending yesterday in local time. The latest six weeks are compared with the preceding six. Sport pages also offer 4, 26, 52 or 104 weeks. All-time records and the longest continuous freestyle set include today. Calendar weeks in **Weekly stats** include the week in progress. The dashed line marks the boundary between the two equal halves. Weekly bars in **Training volume** are consecutive seven-day blocks aligned with that boundary.

| Category | What is measured | How to read it |
| --- | --- | --- |
| Performance | Continuous running time or pace, sustained watts, matched pool pace, weight at fixed reps, bodyweight reps per set or estimated 1RM | Lower times and higher power or loads describe the recorded efforts. Swim pace stays descriptive because effort and equipment may vary. |
| Efficiency | Running pace or cycling power at similar HR, pool pace at similar stroke counts | A proxy for output under matched conditions. Identical physiological effort cannot be assumed. |
| Endurance | Longest run, ride or continuous freestyle set each day | Describes the distance sustained in training. A longer session can reflect the workout plan. |
| Training volume | Training time, frequency, distance, working sets, total reps or external volume | More work alone cannot establish improved fitness. Volume and longest distance never fill a missing performance or efficiency headline. |

- **Performance and efficiency by sport** shows one benchmark per discipline. Repeated efforts on the same date contribute one daily median. Latest shows the last matching day. Comparing the medians of both halves requires five distinct days per half for swim pace and three for other measures. The line in **Progress** takes the median of that many consecutive matching days. Only exactly equal medians count as unchanged. A change describes the recorded values without rating performance. Insufficient matches leave the delta and percentage blank. Rolling medians restart across gaps between nonadjacent comparison periods.
- **Swimming** defaults to pool pace for the same set distance, stroke, pool length and prior rest band. **Stroke count** optionally narrows the comparison. Similar stroke counts can occur with different equipment and effort. The headline describes recent pace, and the row shows both medians without a performance rating. The swim pace sparkline uses the same five-day median as the chart.
- With enough data, running and cycling favour similar heart rates and strength favours identical rep counts. Within each measure, coverage across both halves, total matching days and recency take priority. [Season focus](#season-focus) determines which eligible benchmark appears first. A personal record or an especially large gain gets no extra weight. If coverage is thin, the latest reading and the missing evidence remain visible.
- **Training volume** includes completed sessions only. Choose time or training days on Overview. A sport also offers distance or strength volume when applicable. Missing dates or measurements suppress the change in totals. **Endurance** tracks the longest daily run or ride by type, or longest uninterrupted freestyle set by pool length. This describes recorded workload. A longer session alone cannot establish improved fitness.
- **Recovery** pairs each reading with the same weekday one half-period earlier. Both averages use those pairs. A change requires at least 75% of possible pairs. Sparklines show weekly averages with at least four readings per week. Open **View trends** for individual days.
- **Cycling → Estimated FTP** shows your 90-day estimate and its history. Open any point to inspect the ride that set that value. Choose **Show full history** to include earlier dates outside the selected period.

**Training review** ends yesterday by default. Change **Through** to revisit an earlier date. The two adjacent 42-day windows cover the same weekdays. The twelve bars show consecutive seven-day blocks aligned with those windows. Expand **Consistency by day** to select a date and open its sessions. **Intensity and recovery** shows zone exposure and matched readings.

- Session time includes timer time during pool rests. Sport shares use recorded durations. A multisport leg counts as a session. Several sessions on one date count as one training day.
- A session or a daily Garmin record establishes coverage for that date. A gap counts consecutive observed dates without a session. A missing date breaks the count. Coverage cannot prove all workouts were uploaded. Volume and frequency changes require 84 observed days. Missing durations also suppress time changes for the affected sport and overall. Percentages require a nonzero baseline.
- Heart-rate shares use only measured time under the current zone settings. Check the coverage totals for both periods. For sleep, overnight HRV and resting HR, each date is paired with the date six weeks earlier. Both means use only complete pairs for that measure. Changes require at least 32 of 42 pairs.

**Compare individual efforts** carries over the selected benchmark and conditions from **Progress**. Opening **Compare efforts** directly defaults to the group with the most distinct training dates. Pick the benchmark and comparison group above the chart. Select a dot to inspect the recording, or expand **Matching sessions** to open a row or tick two sessions to compare. **How sessions match** explains the rules and counts sessions with no eligible effort. A session can contribute to several groups.

| Sport | Recorded efforts | Efficiency / fixed reps |
| --- | --- | --- |
| Swimming | Active seconds per 100 m for sets with the same distance, stroke, pool length and preceding rest band. Opening sets form their own group. | Same conditions, plus two-stroke bands of average strokes per length. Mean [SWOLF](https://support.garmin.com/en-US/?faq=z7QHGpBDDH7wDJsSKjxRi9) combines seconds and strokes per length. |
| Cycling | Highest time-weighted watts per ride over 5, 20 and 60 continuous minutes, separated by ride type. Measured zeros count. | Watts in steady five-minute blocks at similar heart rates. |
| Running | Fastest continuous 5 and 10 km per run. Start at recorded samples and interpolate the finish. Group by type and whole-run ascent per km (under 5, 5 to under 15, 15 or more, unknown or indoor). | Pace in steady five-minute blocks at similar heart rates. Outdoor blocks require elevation, absolute net grade at most 1% and absolute grade at most 3% each minute. |
| Strength | Working sets, reps, external volume and eligible 1RM estimates per exercise per session. | Recorded weight at the same exercise and rep count. Range of motion and technique can vary. |

Only complete pool lengths qualify. Mixed strokes, drills, unknown strokes and uncertain breaks are excluded. Prior recorded idle time is grouped at upper limits of 15, 30, 60 and 120 seconds. Sets with longer rests or timing discrepancies over two seconds between lengths or across a rest are skipped. A moving-time fallback can support an activity summary but cannot establish sets.

Runs and rides split at timer stops or sample gaps over 10 seconds. An unexplained timer discrepancy over two seconds excludes the session. Power and HR readings apply until the next sample. A missing required reading invalidates its window. HR accompanies a best effort only when complete. The optional temperature filter uses 10 °C bands of session averages and excludes sessions without a measured temperature. A device can record a different temperature from the air.

Efficiency skips the first ten elapsed minutes of runs and rides. Each minute of a five-minute block must stay within 15% of mean speed or power. Average HR uses 5 bpm bands. **First vs second half** uses the longest uninterrupted even number of qualifying blocks, at least 20 minutes, with each block within 10% of the first. It spans all HR bands in the same conditions. The changes show second-half minus first-half HR and the relative change in speed or watts. A positive speed change means faster running.

In **Compare efforts**, each dot represents one eligible effort. Higher on the chart means faster or greater output. Best uses the individual efforts. Latest uses the last matching day's median for efforts. Sets, total reps and external volume sum the recorded contributions for each exercise that day. Unmeasured loads do not count as zero. The highest session total is labelled separately. The line uses the same rolling median as **Progress**, giving every training date the same weight. The percentage compares the two period medians using the same evidence rule as **Progress** and requires a nonzero baseline. A negative time change means faster. The alternative scatter view includes all effort bands under the other selected conditions.

These thresholds are practical filters for descriptive comparisons. They do not establish statistical significance, equivalent routes, identical effort, physiological efficiency or race potential. Wind, equipment, surface, sensor accuracy, training intent and recovery can affect results. A best segment within training may be submaximal.

### Cycling FTP

The app recomputes the estimate from existing FIT power streams whenever the training log reloads. For each ride it takes **95% of the best continuous 20-minute average power** from that ride and the preceding rides in a 90-calendar-day window. Each average is weighted by time and includes recorded zeros. The continuity and timer rules above apply. A ride summary, speed or heart rate alone cannot supply an estimate. Syncing an older ride or replacing its recording updates the relevant history automatically.

The [20-minute test convention](https://pubmed.ncbi.nlm.nih.gov/31952081/) assumes a maximal effort. Regular training can be easier, and the [conversion varies by athlete and protocol](https://pmc.ncbi.nlm.nih.gov/articles/PMC8783871/). The 90-day lookback is a display and recency choice. It includes all recorded cycling types. A rolling peak can hold steady across easy rides or drop as older rides leave the window. These changes alone cannot demonstrate a change in fitness.

- **Current** uses the 90 days through today and stays blank if no effort qualifies. The chart uses the last available estimate on each qualifying ride day. Earlier points cannot use later rides. Selecting a shorter period only filters the chart. The source ride can predate the visible range. The line breaks when a previous peak has expired before the next point.
- **Rides without power** still contribute to training time, frequency, distance, speed and recorded heart rate. See **Cycling → Progress → Endurance** for longest rides by type. Rides without watts add no FTP points or power-based efficiency measurements. The app never derives watts from speed, gradient or heart rate. All rides use the same 20-minute rule, regardless of workout title.
- **Settings → Manual FTP override** keeps your chosen value for Power / FTP across all rides. Clear it to use the estimate available at each ride, including shorter rides with a recent qualifying effort. Missing references leave the ratio blank. Saving the first manual value or a change dates it today, with one value per date. Clearing the override preserves those dated entries. The automatic series is independent of manual values.

### Running

**Running → Progress** opens with **Pace at the same heart rate**, explained under [Same heart rate](#same-heart-rate).

**Recent runs** lists the runs in the selected period and today, with the distance, time, average pace, heart rate and run-free days before each one. Other sports can fall on run-free days. The list adds no target or safe limit. **Pace, heart rate and endurance** holds the matched comparisons. It starts folded when the first measure has nothing to compare.

### Same heart rate

A faster run or swim, or more watts, can simply mean a harder session. **Pace at the same heart rate** and **Power at the same heart rate** take effort out of the comparison. The panel opens the Running page and closes the Swimming and Cycling pages. Each dot is one session, and a higher dot is better. Select one to open the session.

- **Runs and rides are converted.** Speed on level ground and watts rise about in proportion to heart rate above resting. Every steady block of five minutes after the first ten minutes moves along that line, using your average resting heart rate. A session counts with the median of its blocks. The common heart rate is the median of all compared blocks rounded to 10 bpm. Another choice would change the values but not the percentages between sessions. Blocks more than 20 bpm away from it and sessions with timer stops of unknown position are left out.
- Runs need near-level ground, and treadmill runs don’t count. Indoor and outdoor rides are never mixed, because their watts can come from different devices. The kind that allows a verdict counts, otherwise the one with more comparable days. Without any resting heart rate there is no conversion and no panel.
- **Swims are not converted.** Heart rate lags behind a short set and falls in each rest, so there is no reliable line. Only freestyle sets of at least 50 m count, all of one distance and pool, with an average heart rate within 10 bpm of a common one. That is the step of ten closest to your usual heart rate with five days on both sides. Rests of more than two minutes, probable missed turns, journal exclusions and sets with more than ten seconds without a reading are left out. The distance and pool that allow a verdict are used, with the most comparable days if several do. Wrist readings are less reliable in water, and fins or a pull buoy are not detected.
- The headline compares medians: the last six weeks with the six before or, within six weeks after a break of at least 14 days, all sessions since with the six weeks before the break. It needs three days on both sides, five for swims, and usual heart rates within 10 bpm of each other. Beyond that, the conversion would decide the verdict instead of your sessions. The line below says whether the sessions since the break changed among themselves. Later it names the level from before the break.
- Once the last session is 28 days ago, the panel shows your level from the last six weeks of training. New sessions are compared with it.
- Heat, fatigue, wind or a wrong reading can move single sessions.

### Swimming

**Swimming → Progress** opens with **How your swims were built**. Each row is one swim, newest first and including today. Each block is one set without a stop, in the order you swam it. All rows share one distance scale with your freestyle target, so longer blocks are longer swims. Colour separates freestyle under 100 m, 100–199 m, 200 m or more, and everything else: other strokes, drills and sets with a timing gap. It does not show pace, which varies with the plan for the day. Select a row for the sets, paces and rests. Repeats in a row read as one line, for example **6 × 100 m**.

A set with a length in under 60% of your usual time for that pool and stroke has an unknown pace and cannot be a personal best in **Performance by distance**. The watch probably missed a turn. The rule needs at least 20 recorded lengths. The recording, distance and matched comparisons stay unchanged. Exclude such a set from comparisons in its training journal.

Below are current CSS, interval pace, longest continuous freestyle in the selected period and average weekly distance. Select a card, or **Pace, stroke count, endurance and records**, to open the detailed charts. The optional freestyle target uses the longest verified uninterrupted freestyle set across all dates. Ten 100 m repeats count as 1,000 m of volume and a longest swim of 100 m.

- **Performance development** shows each eligible set. Pace matches stroke, exact distance, pool length and prior rest. Opening sets form their own group. Efficiency also matches a two-stroke band per length. Each date contributes one median to the five-day rolling line. The dashed divider splits the selected range into equal halves. Expand **Matching rules and observations** for quartiles, sample sizes and sessions.
- **Performance by distance** lists exact eligible sets at standard distances from 50 to 3,800 m, with a row for your freestyle target if you set one. Personal best time and pace come from the same fastest set across all dates and eligible conditions. Select the time to inspect the swim or a distance to chart it. Each distance uses the best-covered matching group unless you choose another. Recent typical pace needs five distinct days in the recent half. The summary falls back to the latest daily median. A pace change needs five days in each half. A dash means insufficient evidence.
- **Swimming efficiency** plots pace against watch-recorded strokes per length for the same interval conditions. Darker points are newer. In dark mode the brighter ones are. The summary uses medians of daily medians. SWOLF adds seconds and strokes per length. Distance per stroke divides metres by recorded strokes. Stroke rate divides strokes by active minutes. No equipment or intensity is inferred.
- **Endurance development** compares daily longest continuous distances and times separately for each pool length. The chart uses a three-day rolling median. The card trend compares medians of daily longest distances. Timing gaps, mixed strokes and drills cannot count toward the target. Rest ratio is elapsed time less active time, divided by elapsed time. Distance per session covers all strokes. Both use daily medians. Pace fade measures percentage change in time from the first to last equal parts of matched sets with at least four lengths, skipping an odd middle length. Positive values mean slowing.
- **Training volume** retains the weekly totals. The summary averages fully observed seven-day blocks with complete distance readings. Observed rest weeks count as zero. Incomplete weeks break the sparkline and suppress the change between halves. More metres alone say nothing about pace or efficiency.

**Swimming → Progress → CSS → Manage CSS and eligibility** lets you choose the source independently of the chart range. A manual override takes priority, followed by a valid selected test, then a recent estimate. Without any of these the panel shows **Insufficient data**. Session RPE, workout names and fast-looking intervals alone never qualify a set.

1. **Tested CSS** requires you to select the exact 400 m and subsequent 200 m in the same recorded swim and confirm both were maximal, unassisted efforts in a dedicated test. The selected test stays in use until cleared, replaced or invalidated. Check the swim date when using an older test.
2. **Estimated CSS** uses only individual sets you mark as unassisted and high intensity (9–10 out of 10). The last 42 local calendar days include today. Each distance needs at least two distinct dates in the same pool length. Take the median time per date for each distance. The slowest daily median can exceed the fastest by at most 5%. Use the median of those daily medians for each distance. If several pool lengths qualify, the group with the latest effort wins. Expired sets drop out on refresh.
3. **Manual CSS** accepts 30–300 seconds per 100 m. For example, enter 105 for 1:45. Clear the override to restore the next eligible source. Legacy undated profile values are never silently reactivated.

The [CSS pace formula](https://mastersswimmingtasmania.com.au/wp-content/uploads/sites/16/2019/05/180902-pacing-CSS.pdf) is **(400 m seconds − 200 m seconds) ÷ 2** in seconds per 100 m. For example, 400 seconds and 190 seconds give 105 seconds per 100 m. The 200 m must be faster per 100 m. Garmin Lab rejects a 400 m pace more than 15% slower. Garmin Lab uses these conservative cutoffs to screen recordings. They describe eligibility only.

Both calculations require exact continuous freestyle sets at 30–300 seconds per 100 m with matching active lengths in a known pool. Only the opening set or one after at least 120 seconds of recorded idle time qualifies. Timing gaps or overlaps over two seconds, journal exclusions, drills, mixed strokes, incomplete lengths and moving-time fallbacks are excluded. Longer sets are never split. Garmin lap records overlapping the lengths do not count again.

**CSS history and evidence** retains each change of active source, value or supporting sets, including same-day changes and loss of eligibility. Entries include the calculation timestamp, local effective day, quality, recorded set identities, pool and times. The last entry on each local date applies to that day. The chart plots dated changes within the selected period. The card compares consecutive updates and the rolling median uses three updates. Source changes, pool changes and lapses in eligibility reset the trend. A later selection never backfills earlier dates. The log checks the selected evidence again after a sync or journal edit. The original snapshots remain available if a set changes.

In **Activities**, choose Swimming and open a session. Active pace, speed and the CSS ratio use swim time. Elapsed pace and speed include every break. The activity log and calendar keep the recorded session duration. In **Swimming → Weekly stats**, the selector distinguishes active time, elapsed time, timer time, distance and breaks.

- The parser uses [Garmin FIT pool lengths](https://developer.garmin.com/fit/articles/cookbook/encoding_activity_files.html). It sums the times of active lengths including logged drills, checks active count and distance against the recorded pool length where available, and compares the sum with Garmin moving time. Idle lengths contribute no distance or pace.
- When the lengths are incomplete or inconsistent, Garmin moving time is used if credible. This also covers open water. If neither source is reliable, the UI leaves active pace, speed and CSS blank. At startup a version check rebuilds older derived fields from local Garmin originals once. It preserves recordings, plans and health data. Failed updates remain visible in Settings for retry on the next launch.
- Rest and pauses equal elapsed time minus active time. This includes stopped-timer time. Each set groups consecutive active lengths. The rest after a set is the recorded idle interval only. It can differ from the total break time. [Garmin Auto Rest](https://support.garmin.com/en-IN/?faq=DCSkZ7Mh8910cke7Bg0pt7) can miss short stops, and manual drills and corrections can affect timing. No pause is inferred from low speed or a gap in samples.

**Settings → Daily data gaps** lists missing dates between the first and last imported health days and dates missing one or more of six daily indicators. A recorded zero is distinct from a missing value. The date range and coverage apply to data returned by Garmin. They do not prove when the account was created.

## Data ownership and privacy

Everything is served by one FastAPI process on loopback. Use one process and one user. This is a local, unauthenticated application. Do not bind it to a public interface, forward the port or share the computer with untrusted users. Host and origin checks, a custom write header, same-origin content policy and disabled access logs reduce exposure. Fonts are bundled locally. There is no remote analytics or hosted AI service. Optional local interpretation uses Ollama on this Mac. See the [Garmin Personal API FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) for personal, non-commercial use and data handling.

`private/lab.sqlite3` includes **sensitive health records, personal notes, account metadata, original files and GPS coordinates**. The database is protected by file permissions and is not encrypted by the app. Use disk encryption and protect any backups. Stop the app before copying the whole private directory, including SQLite sidecars. Keep backups outside the repository. The frontend receives selected measurements and local entries, never credentials, raw responses, archives or coordinates. Journal prose loads only when opened. Insights uses numeric ratings, exercise names and optional journal tags. Git ignores the database, private directory, exports, credentials, text files, caches and build output. Never force-add these files.

**Upgrading** requires only a restart with the updated code. Startup adds `manual_strength`, `strength_entries`, `strength_templates`, `journals`, `brick_links` and the read-only `training_sessions` view if absent. It refreshes elapsed ride and run times from local originals. Workout data uses independent manual IDs or the Garmin activity ID and session index. Garmin imports can replace normalized sessions without deleting local entries. The view selects a single effective exercise list per session. Settings continues to report Garmin import coverage only.

Recovery uses four additional local tables. `check_ins` holds optional daily ratings and notes. `observations` stores individual intensities, stable region and symptom IDs, observation dates and notes. On upgrade, older activity observations become independent daily records. The migration preserves their IDs, ratings, notes and original timing metadata. Follow-ups keep the actual observation day. Linking, editing or deleting a workout leaves symptoms unchanged. `recovery_labels` holds the editable choices. `rehab` stores interventions. Ordered goals use local metadata. A rating is deleted only when you clear or remove it and confirm. If a day changed after you opened its form, saving asks you to reopen it, so an outdated form can’t erase newer ratings. `phase` holds the chosen time and uses a column that already existed. The view `symptom_days` derives one value per complaint and day from these rows without storing anything. Free text from check-ins, observations and rehab is excluded from recovery trend responses and fetched only when opening an entry. Keep backups private.

Insights adds a single revision marker and change triggers at startup. Evidence settings, goal mappings, hidden question keys and the recording preference use local metadata. The current analysis snapshot stays in memory.

Local recording is on by default. `opened_days` stores a view key and local date once per day. `ask_outcomes` stores daily counts by outcome without question text. `feedback` holds previous ratings and notes, plus unanswered questions you explicitly keep in Ask. Turning off recording stops automatic counts and still lets you keep those questions. Clearing ratings and counts preserves hidden question keys and the recording preference.

## Code and verification

- `garmin_lab/garmin.py`, `activities.py`, `health.py` and `fit.py` isolate the provider and parsing. `sync.py` manages the background thread.
- `local.py` validates and saves local strength and journal entries. `strength.py` calculates effective sets, volume, estimates and records. `tests/test_local.py` covers upgrades, reimports, linking, validation, history and deletion against temporary databases.
- `recovery.py` validates and stores observations and tracking preferences. `web/src/monitoring.ts` builds date-aligned series and baselines. `tests/test_recovery.py` and `web/tests/monitoring.test.mjs` exercise these paths with synthetic data.
- `garmin_lab/insights/` contains the local analysis pipeline. `tests/test_insights.py` uses known synthetic relationships and negative controls. `web/tests/insight.test.mjs` checks the comparison form.
- `GET /api/usefulness` returns evidence thresholds, hidden questions, 84-day usage and rating totals, and saved feedback. `POST /api/usefulness/use` records a view. `PUT /api/usefulness/settings` controls recording and `PUT /api/usefulness/hidden` controls visibility by question key. `POST /api/usefulness/feedback` replaces a rating for the same source, key and local day. `DELETE /api/usefulness/feedback/{id}` removes one rating. `DELETE /api/usefulness` clears all ratings and usage counts.
- `db.py` owns SQLite tables. `metrics.py` uses NumPy and Pandas for weekly analysis. `progress.py` combines the period comparisons in `review.py` with matched measurements from `comparison.py` and `efficiency.py`. `trends.py` shares daily aggregation and numeric change status across the views. `swim_progress.py` supplies the sets of each swim, matched sets, records and continuous freestyle for the Swimming page. `css.py` validates CSS evidence and keeps selections and history in existing local SQLite metadata. `cycling.py` rebuilds the FTP history from recorded power. `planning.py` validates athlete settings and plans. `api.py` exposes the local API and built application.
- `GET /api/overview` takes no parameters. It returns `focus`, `checkedIn`, `training` and `rows` in priority order. `training` holds the last 14 dates with the seconds per kind of training, where `null` means none and zero a session without a time. `after` counts how the named `complaint` moved from the day before to the day after, since the date in `since`. The rule lives in `reaction.py`. Each row has a `kind` (`symptom`, `symptoms`, `recovery` or `sport`), a `status` and the values behind it. `symptoms` stands in when no complaint has a rating in the last seven days. Rows without a goal appear once something is recorded. The rules live in `overview.py` and the wording in `web/src/overviewData.ts`. Session counts use 84 completed days. Last sessions and symptom ratings include today.
- `GET /api/recent-training` returns the seven-day window, totals, complete comparison weeks, session contributions, usual ranges, unclassified set count and latest run comparison. Distances are in metres.
- `GET /api/complaints` follows one complaint. `complaint` is `region-symptom` by ID and `sport` is a sport, `training`, `none` or `all`. `start`, `end`, `limit` and `offset` choose the days. Each day has its sessions and the day ratings `previous`, `same.level` and `next`. `null` means unrated, or still to come when `nextPending` is true. `same.around` lists the ratings around training with their `phase`. The `changes` array groups training dates across the selected range, independent of sport filter and page. Each entry has a `kind`, `days`, `worse`, `same` and `better`. `shared` counts days with another kind of training as well. German reports skip the counts. Observation notes are never included.
- `GET /api/progress/return?sport=running` also accepts `cycling`, `swimming` and `strength`. It returns the latest qualifying return in the last 84 completed days, or `null`. Overview and Timeline use the same return calculation. Each window needs three matching days, or five for swim pace. The latest window must start after the first one ends. The comparison prefers a benchmark shared by all three windows and leaves unsupported windows empty.
- `GET /api/progress/effort?sport=running|cycling|swimming` returns every comparable session at the same heart rate, the two windows behind the verdict and the latest break, or `null` without such a session. `match` names the kind of session that counts, `reach` the heart rate range for swims. The rule lives in `same_effort.py`. Overview shows the same verdict.
- `GET /api/recovery/preferences?editor=true` includes `measures` and a sorted list of exercises with recorded weight and repetitions. `PUT /api/recovery/preferences` preserves the stored measures when omitted. `swimDistance` is an integer from 50 to 20,000 metres (default 1,000) or `null` to clear the target. `/api/progress/swimming` returns it as `target`. `strengthExercise` limits the Overview highlight to that exercise at the best-covered rep count. A missing match leaves the highlight empty. Use `null` for automatic selection.
- `/api/progress`, `/api/progress/swimming`, `/api/comparison` and `/api/timeline/events` default to yesterday. `swims` in `/api/progress/swimming` also includes today. Progress and Timeline events accept an explicit `end` through today. Training review and Insights require completed dates.
- `/api/progress` and `/api/timeline` return compact per-sport `highlights` alongside detailed `sports` series, middle ranges and activity IDs. `category` identifies the measure type. `status` is `insufficient`, `unchanged`, `increased` or `decreased`. `/api/comparison` adds the underlying attempts. `GET /api/css` returns eligible choices and current selections. `PUT /api/css` accepts manual, test or hard-effort updates and validates recorded inputs locally. `/api/log` carries the active `cssReference` and dated `cssHistory`.
- `web/src` contains React and TypeScript views, Tailwind styling and Recharts. The built UI is served from `web/dist`. For frontend development run `pnpm --dir web dev` with the backend running. Vite proxies local API requests.

After the first launch, run the checks from the repository root.

```sh
.venv/bin/python -m pip install -e '.[dev]'
.venv/bin/python -m pytest -q
.venv/bin/ruff check garmin_lab tests
pnpm --dir web install --frozen-lockfile
pnpm --dir web test
pnpm --dir web run build
```

The frontend summary tests use Node 22.6 or newer. Backend tests use temporary databases, generated FIT bytes and mocked HTTP transports. They block live Garmin calls. The initial local validation included a real key exchange, historical activity and wellness backfill, rate-limit recovery, repeated sync, independent oldest-first pagination, database integrity, a clean installation and desktop/mobile browser checks. No personal measurements or identifiers are published here. Key expiry, forced authentication failures, corrupt updates and synthetic multisport boundaries were tested offline. Conditional feeds and all possible devices cannot be verified with one account. See [verification scope](docs/garmin.md#verification-scope).

### Guided Timeline

**What changed?** looks for a return after at least 14 monitored days without that sport, including up to a year of earlier history. Each return compares up to 21 days on either side of the break, ending no later than the selected date. Other sports count as training throughout. The most recent eight returns are shown. Select **Explore comparison** to load both intervals, effort and relevant chart rows. Manual dates and metric controls remain available.

Prompts use descriptive thresholds. Two successive 14-day periods flag changes in training time (25% and an hour), sport share (20 percentage points), zone 4–5 time (25% and 20 minutes, with at least 80% heart rate coverage per session), sleep (45 minutes), HRV (15% and 5 ms) or resting HR (5 bpm). Performance uses the latest two four-week periods and a 3% change on a benchmark chosen by matching coverage. These are navigation aids, with no inference about causes.

### Local analyst and weekly reviews

Install Ollama with `qwen3.5:9b` on this computer for local question classification and selection of supporting evidence. **Settings → Local analyst** checks the model without loading it. **Test with sample data** runs a synthetic comparison. The app only connects to `127.0.0.1:11434`, bypasses proxies, rejects redirects and remote model metadata, and uses no web search or cloud fallback. The default context is 4,096 tokens with five minutes idle time. The app does not download models or change global Ollama settings.

**Ask** recognises German and English questions. **Charts and weekly summaries** in Local analyst settings sets the default for explanations, weekly reviews and ambiguous questions. It starts in German. Change it to English at any time. Existing weekly snapshots keep their original content until you refresh them.

Choose **Last week** in **Weekly overview** to read the most recent complete Monday–Sunday review. While Garmin Lab runs, it checks at startup after sync and roughly every 15 minutes for a missing review. At least one day or training session in that week is required for automatic preparation. Training and recovery use the preceding week. New reviews compare matched performance over the latest six weeks with the previous six. Existing saved reports retain their original windows. The next planned race within four weeks can appear. A missing model leaves the calculations available. Use **Refresh saved review** to replace that week's snapshot after a sync or when Qwen is available again.

The local `weekly_reviews` archive stores dates, measured summaries, sources, goals and selected plan details. Chart links reopen the current log. Historical measurements can differ after edits. Journal excerpts are off by default. Enabling them lets up to three short activity notes per request inform the selection of evidence. New reports store the resulting selection without note excerpts. Keep backups private. The model never receives GPS tracks, raw FIT files, tokens or check-in notes from the log.

### Explain this

Use **Explain this** on a sport benchmark, training volume, cycling FTP, recovery selection, Insights result, brick comparison, Timeline or training review. **Ask AI** on a Timeline event keeps its dates and training scope. Read the short answer first. Click a source marker such as **F2** to inspect the exact comparison or expand **Measurements and sessions** to see all the evidence and open supporting activities.

Python calculates values, sample sizes, directions and limitations from the selected log entries. Qwen can select relevant statements by source ID and choose a follow-up from a fixed list. Python inserts the figures into the answer and retains required evidence. Unknown IDs, missing primary sources, repeated sources, unrecognised questions in the follow-up field and free text from the model trigger a calculated fallback. It also works offline. Check the selected sport and dates because a question can be misunderstood. Selected efforts and associations cannot establish a cause.

### Ask Garmin Lab

The start page suggests only questions your log can currently answer. A named exercise is compared at the same reps. Ask says so when a question falls outside its comparisons, such as advice about future training, records, distance totals or the current day, and links to the view that helps.

By default, Ask compares the latest six completed weeks with the previous six or searches the last 84 days for an association. Explicit dates and follow-up periods take precedence. Choose **Ask about this** on an analysis page, from an explanation or weekly review. Try “What happened before my strongest runs on Sundays?” followed by “Compare with Thursdays.” The app ranks daily results within a matched benchmark and lists up to five dates per weekday with previous-day sessions and sleep. These selected examples cannot establish what caused a change. For relationships such as lower-body strength and running pace, the app uses the existing Insights evidence thresholds.

Try “How do I run after 90 minutes of cycling at 80% FTP?” The default search includes rides within 15 minutes and five percentage points of your targets. The answer displays the actual filters, matched days and available comparisons. For finer control, start with the filters in Brick analysis.

Try “Wie hat sich meine Laufpace seit der Pause entwickelt?” The most recent recorded return in range sets the comparison. The first and last 21 completed days after returning are compared with the same baseline before the gap. A shorter return uses equally short periods. The latest comparison requires a separate, non-overlapping window. All three periods must share a benchmark before a narrowing gap is reported. Average weekly distance requires monitored dates and complete distance measurements. A break in recording cannot establish an injury or recovery.

If AI is disabled or unavailable, keyword matching supports common questions. Use **Refine dates and sport** to override the selection or **New conversation** to clear the context. The last 20 turns are kept in page memory. Only the two most recent answered questions, current selection and current question go to the local classifier. Refreshing clears the conversation. Saved weekly reviews remain available.
