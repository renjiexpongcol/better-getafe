// Celebrations shown on the website. Dates are whole days in `timeZone`, and
// both days are included. A campaign starts and stops by itself.
//
// Every value is plain data, so the same list can later come from the database.
// To add a celebration, see docs/SEASONAL_CAMPAIGNS.md.
export const SEASONAL_CAMPAIGNS = [
  {
    id: 'new-year-2027',
    enabled: true,
    placements: ['home-hero', 'home-page', 'assistant'],
    animation: 'new-year',
    startsOn: '2026-12-31',
    endsOn: '2027-01-02',
    timeZone: 'Asia/Manila',
  },
]
