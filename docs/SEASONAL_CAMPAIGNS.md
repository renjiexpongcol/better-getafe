# Seasonal campaigns

A seasonal campaign turns the homepage title into an animated doodle, plays a show over the homepage and dresses up the AI assistant. Everything returns to its everyday look when it ends. It starts and stops by its dates, so no code has to be removed afterwards.

## Files

| File | Purpose |
| --- | --- |
| `src/data/seasonalCampaigns.js` | The list of campaigns |
| `src/services/seasonalCampaigns.js` | Date rules, with no display code |
| `src/hooks/useSeasonalCampaign.js` | Gives a page the campaign running now and updates it at midnight |
| `src/components/seasonal/SeasonalTitle.jsx` | Shows the title and loads the doodle |
| `src/components/seasonal/NewYearTitle.jsx` | The New Year doodle |
| `src/components/seasonal/SeasonalShow.jsx` | Loads the show over the homepage |
| `src/components/seasonal/NewYearShow.jsx` | The New Year fireworks and the year in golden sparks |
| `src/components/seasonal/fireworks.js` | Draws the fireworks and the year |
| `src/components/seasonal/SeasonalAssistant.jsx` | Adds the celebration to the AI assistant |
| `src/components/seasonal/NewYearAssistant.jsx` | The New Year look and greeting of the AI assistant |
| `src/components/seasonal/NewYearAnimation.jsx` | The confetti and fireworks behind the doodle |

## Add a celebration

1. Add an entry to `src/data/seasonalCampaigns.js`. `startsOn` and `endsOn` are both included, in `timeZone`. `placements` lists where it shows: `home-hero` (the homepage title), `home-page` (the show over the homepage) and `assistant` (the AI assistant).
2. Set `animation` to the name of a doodle.
3. For a new doodle, create a component in `src/components/seasonal` and add it to `doodles` in `SeasonalTitle.jsx`. It gets `source` (the element with the real title), `text`, `moving` (false when motion is off) and `paused` (true when it is off screen). Avoid anything that flashes.
   For the assistant, add a component to `themes` in `SeasonalAssistant.jsx`. It gets `part` (`launcher`, `header` or `greeting`), `language` and `moving`. Its styles must depend on its own elements, such as `.resident-ai-launcher:has(...)`, so that nothing is left when the campaign ends.
4. Run `npm run test:seasonal-campaigns`.

Set `enabled: false` to switch a campaign off.

## When it does not move or show

- The fireworks are left out when the visitor prefers less motion, uses high contrast or saves data, or when **Homepage animations** is off. They play once for each page load, a few shots and the year, and end early when the visitor scrolls down.
- The doodle stands still, without confetti, when the visitor prefers less motion or **Homepage animations** is off in the admin settings.
- The plain title and the everyday assistant show when the visitor uses high contrast or saves data, or when the files cannot be loaded.

The dates use the clock of the visitor's device. A device with the wrong date can show a campaign early or late.

## Later: campaigns from the database

This is not built yet. The campaign fields can become the columns of a `SeasonalCampaign` table:

| Field | Column |
| --- | --- |
| `id` | `id`, text, primary key |
| `enabled` | `enabled`, boolean |
| `placements` | text array |
| `animation`, `timeZone` | text |
| `startsOn`, `endsOn` | `date`, sent as `YYYY-MM-DD` text |

1. Create the table with a numbered migration (`docs/DATABASE_MIGRATIONS.md`) and read it with `tableRepository` (`docs/TYPEORM_MIGRATION.md`).
2. Return the campaigns from a public endpoint. Let the admin page choose `animation` from the names that the website knows.
3. Pass that list as the second argument of `useSeasonalCampaign`. Keep the same array between renders. The date rules and animations stay as they are.
