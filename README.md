# MissionWatch schedule history

Observed launch schedules, one file per launch in `launches/`. Written automatically by the
"Collect launch schedules" workflow; do not edit by hand.

| | |
|---|---|
| Launches tracked | 100 |
| Observations | 100 |
| Launches with at least one change | 0 |
| Scheduled time changes | 0 |
| Status changes | 0 |
| Date precision changes | 0 |
| First observation | 2026-12-24T19:34:55Z |
| Latest change recorded | 2026-12-24T19:34:55Z |
| Invalid records skipped in the latest changed run | 0 |

- An observation is added only when the time, status or date precision differs from the last one.
- `observedAt` is when MissionWatch saw the value, not when the provider decided it.
- A changed date is not always a postponement: read it together with `precision`.
- Reasons for a change are not recorded and must not be inferred.
- Coverage: the nearest 100 upcoming launches, about once an hour. Runs can be late or missed.

Data: [Launch Library 2](https://thespacedevs.com/llapi) by The Space Devs.
