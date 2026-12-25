# Delay prediction: data collection plan

MissionWatch does not predict delays. When Phase 6 was built (December 2026), schedule recording had just started and not one date change had been recorded. The [SRS](SRS.md) (Phase 6) asks for statistics and a collection plan in that case, not an unsupported model. The statistics are on the Launch Intelligence page (`/intelligence`); this is the plan.

## The question

> A launch date has just become known to the day. Will the launch be postponed within the next seven days?

- **Start:** the first observation of a launch with a date known at least to the day, before launch.
- **Postponed:** within seven days of the start, the launch moves at least 12 hours later than its date at the start. Twelve hours counts a scrub to "same time tomorrow, a little earlier", but not a new window on the same day.
- **Kept:** seven days were observed, or the launch flew, without such a move.
- **Unclear:** the date became vague again (for example "March"), so the move cannot be measured. Left out and counted separately.
- One case per launch. The rules are `classify` in `core/util/schedule-analysis.ts`, and the page uses the same code.

## What is collected

`collect-schedule.mjs` records the time, status and date precision of the nearest 100 launches whenever they change, plus the rocket, site, mission type and orbit. `dataset.json` on the `schedule-data` branch holds all of it, and every commit is a dataset version.

Known limits:

- GitHub runs the job every few hours, not at fixed times. Changes in between are merged into one, and the observed time can be hours late.
- Rocket, site, mission type and orbit are the latest known values. A model must take them from the commit at the start of each case, or information from the future leaks in.
- Launches already dated when recording began (24 December 2026) have a late start. Leave them out of training, or compare results with and without them.
- Reasons for a change are not recorded.

## When to start

| Needed | Minimum | Why |
|---|---|---|
| Finished cases | 300 | Leaves about 90 of the latest launches for testing |
| Postponed cases | 50 | A rule of thumb of 10 events per input allows about five inputs |
| Days observed | 180 | Covers more than one season and allows a split by time |

These are judgement calls, not guarantees. The Launch Intelligence page shows the progress.

## How a model will be judged

1. **Inputs known at the start only:** provider, rocket, site, mission type, days until launch, date precision, earlier moves.
2. **Split by time.** Train on earlier launches, test on the latest 30%. Never a random split.
3. **Baselines first:** the overall share of postponed launches, then each provider's share.
4. **Models:** logistic regression, then gradient boosting only if there is enough data for it.
5. **Measures:** Brier score and a calibration plot, with bootstrap intervals.
6. **Publish only if** the model beats both baselines on the test launches and the interval of the improvement excludes zero. Otherwise report the result and keep the prediction unavailable.
7. **When published:** show the model version, dataset commit, evaluation and SHAP contributions, described as how the model behaves and never as the cause of a delay.

Training can run in GitHub Actions and publish a small file with the results, so it needs no paid hosting.
