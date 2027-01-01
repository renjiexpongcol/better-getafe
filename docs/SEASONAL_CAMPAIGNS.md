# Seasonal campaigns

A seasonal campaign shows a greeting, an animation and a decorated page title in the homepage welcome area. It starts and stops by its dates, so no code has to be removed afterwards.

## Files

| File | Purpose |
| --- | --- |
| `src/data/seasonalCampaigns.js` | The list of campaigns |
| `src/services/seasonalCampaigns.js` | Date rules, with no display code |
| `src/hooks/useSeasonalCampaign.js` | Gives a page the campaign running now and updates it at midnight |
| `src/components/seasonal/SeasonalCampaign.jsx` | Shows the greeting and the stop button, and loads the animation |
| `src/components/seasonal/NewYearAnimation.jsx` | The New Year animation |
| `src/components/seasonal/NewYearTitle.jsx` | The New Year artwork for the page title |

## Add a celebration

1. Add an entry to `src/data/seasonalCampaigns.js`. `startsOn` and `endsOn` are both included, in `timeZone`.
2. To use an existing animation, set its name in `animation`. To show only the greeting, leave `animation` and `title` out. `title` is the name of the artwork drawn over the page title.
3. For a new animation, create a component in `src/components/seasonal` and add it to `animations` in `SeasonalCampaign.jsx`. Move it with CSS animations. They can repeat, because `SeasonalCampaign` gives visitors a stop button and pauses them off screen. Avoid anything that flashes. Title artwork works the same way, with `titles` in the same file.
4. Run `npm run test:seasonal-campaigns`.

Set `enabled: false` to switch a campaign off.

## When only the greeting shows

The decorated title also stays, without moving, unless high contrast or data saving is on.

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
| `placement`, `animation`, `title`, `greeting`, `timeZone` | text |
| `startsOn`, `endsOn` | `date`, sent as `YYYY-MM-DD` text |

1. Create the table with a numbered migration (`docs/DATABASE_MIGRATIONS.md`) and read it with `tableRepository` (`docs/TYPEORM_MIGRATION.md`).
2. Return the campaigns from a public endpoint. Let the admin page choose `animation` from the names that the website knows.
3. Pass that list as the second argument of `useSeasonalCampaign`. Keep the same array between renders. The date rules and animations stay as they are.
