# Seasonal campaigns

A seasonal campaign shows a greeting and a short animation in the homepage welcome area. It starts and stops by its dates, so no code has to be removed afterwards.

## Files

| File | Purpose |
| --- | --- |
| `src/data/seasonalCampaigns.js` | The list of campaigns |
| `src/services/seasonalCampaigns.js` | Date rules, with no display code |
| `src/hooks/useSeasonalCampaign.js` | Gives a page the campaign running now and updates it at midnight |
| `src/components/seasonal/SeasonalCampaign.jsx` | Shows the greeting and loads the animation |
| `src/components/seasonal/NewYearAnimation.jsx` | The New Year animation |

## Add a celebration

1. Add an entry to `src/data/seasonalCampaigns.js`. `startsOn` and `endsOn` are both included, in `timeZone`.
2. To use an existing animation, set its name in `animation`. To show only the greeting, leave `animation` out.
3. For a new animation, create a component in `src/components/seasonal` that calls `onFinish` when it ends, and add it to `animations` in `SeasonalCampaign.jsx`. Keep it under five seconds, or give visitors a way to stop it.
4. Run `npm run test:seasonal-campaigns`.

Set `enabled: false` to switch a campaign off.

## When only the greeting shows

- The visitor prefers less motion, uses high contrast or saves data.
- **Homepage animations** is off in the admin settings.
- The animation file cannot be loaded.

The dates use the clock of the visitor's device. A device with the wrong date can show a campaign early or late.

## Later: campaigns from the database

This is not built yet. The campaign fields can become the columns of a `SeasonalCampaign` table:

| Field | Column |
| --- | --- |
| `id` | `id`, text, primary key |
| `enabled` | `enabled`, boolean |
| `placement`, `animation`, `greeting`, `timeZone` | text |
| `startsOn`, `endsOn` | `date`, sent as `YYYY-MM-DD` text |

1. Create the table with a numbered migration (`docs/DATABASE_MIGRATIONS.md`) and read it with `tableRepository` (`docs/TYPEORM_MIGRATION.md`).
2. Return the campaigns from a public endpoint. Let the admin page choose `animation` from the names that the website knows.
3. Pass that list as the second argument of `useSeasonalCampaign`. Keep the same array between renders. The date rules and animations stay as they are.
