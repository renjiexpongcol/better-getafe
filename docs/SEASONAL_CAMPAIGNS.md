# Seasonal campaigns

A seasonal campaign turns the homepage title into an animated doodle. It starts and stops by its dates, so no code has to be removed afterwards.

## Files

| File | Purpose |
| --- | --- |
| `src/data/seasonalCampaigns.js` | The list of campaigns |
| `src/services/seasonalCampaigns.js` | Date rules, with no display code |
| `src/hooks/useSeasonalCampaign.js` | Gives a page the campaign running now and updates it at midnight |
| `src/components/seasonal/SeasonalTitle.jsx` | Shows the title and loads the doodle |
| `src/components/seasonal/NewYearTitle.jsx` | The New Year doodle |
| `src/components/seasonal/NewYearAnimation.jsx` | The confetti and fireworks behind the doodle |

## Add a celebration

1. Add an entry to `src/data/seasonalCampaigns.js`. `startsOn` and `endsOn` are both included, in `timeZone`.
2. Set `animation` to the name of a doodle.
3. For a new doodle, create a component in `src/components/seasonal` and add it to `doodles` in `SeasonalTitle.jsx`. It gets `source` (the element with the real title), `text`, `moving` (false when motion is off) and `paused` (true when it is off screen). Avoid anything that flashes.
4. Run `npm run test:seasonal-campaigns`.

Set `enabled: false` to switch a campaign off.

## When it does not move or show

- The doodle stands still, without confetti, when the visitor prefers less motion or **Homepage animations** is off in the admin settings.
- The plain title shows when the visitor uses high contrast or saves data, or when the doodle cannot be loaded.

The dates use the clock of the visitor's device. A device with the wrong date can show a campaign early or late.

## Later: campaigns from the database

This is not built yet. The campaign fields can become the columns of a `SeasonalCampaign` table:

| Field | Column |
| --- | --- |
| `id` | `id`, text, primary key |
| `enabled` | `enabled`, boolean |
| `placement`, `animation`, `timeZone` | text |
| `startsOn`, `endsOn` | `date`, sent as `YYYY-MM-DD` text |

1. Create the table with a numbered migration (`docs/DATABASE_MIGRATIONS.md`) and read it with `tableRepository` (`docs/TYPEORM_MIGRATION.md`).
2. Return the campaigns from a public endpoint. Let the admin page choose `animation` from the names that the website knows.
3. Pass that list as the second argument of `useSeasonalCampaign`. Keep the same array between renders. The date rules and animations stay as they are.
