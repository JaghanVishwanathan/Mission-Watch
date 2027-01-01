# MissionWatch schedule history

Observed launch schedules, one file per launch in `launches/` and all of them together in
`dataset.json`. Written automatically by the
"Collect launch schedules" workflow; do not edit by hand.

| | |
|---|---|
| Launches tracked | 119 |
| Observations | 139 |
| Launches with at least one change | 12 |
| Scheduled time changes | 17 |
| Status changes | 10 |
| Date precision changes | 10 |
| First observation | 2026-12-24T19:34:55Z |
| Latest change recorded | 2027-01-01T20:28:58Z |
| Invalid records skipped in the latest changed run | 0 |

- An observation is added only when the time, status or date precision differs from the last one.
- `observedAt` is when MissionWatch saw the value, not when the provider decided it.
- A changed date is not always a postponement: read it together with `precision`.
- Reasons for a change are not recorded and must not be inferred.
- Coverage: the nearest 100 upcoming launches. GitHub decides when the scheduled job really runs,
  often only every few hours, so several changes in between are recorded as one.
- Rocket, site, mission type and orbit are the latest known values.

Data: [Launch Library 2](https://thespacedevs.com/llapi) by The Space Devs.
