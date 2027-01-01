import assert from 'node:assert/strict'
import test from 'node:test'
import { SEASONAL_CAMPAIGNS } from '../src/data/seasonalCampaigns.js'
import { activeCampaign, isCampaignActive, nextCampaignChange } from '../src/services/seasonalCampaigns.js'

const newYear = SEASONAL_CAMPAIGNS.find(({ id }) => id === 'new-year-2027')
const manila = value => Date.parse(`${value}+08:00`)

test('the New Year campaign starts at midnight on December 31 in the Philippines', () => {
  assert.equal(isCampaignActive(newYear, manila('2026-12-30T23:59:59.999')), false)
  assert.equal(isCampaignActive(newYear, manila('2026-12-31T00:00:00')), true)
  assert.equal(isCampaignActive(newYear, manila('2027-01-01T00:00:00')), true)
})

test('the New Year campaign stops at midnight on January 3 in the Philippines', () => {
  assert.equal(isCampaignActive(newYear, manila('2027-01-02T23:59:59.999')), true)
  assert.equal(isCampaignActive(newYear, manila('2027-01-03T00:00:00')), false)
  assert.equal(isCampaignActive(newYear, manila('2027-12-31T12:00:00')), false)
})

test('dates follow the campaign time zone and not the device time zone', () => {
  const original = process.env.TZ
  try {
    for (const zone of ['Pacific/Kiritimati', 'Asia/Manila', 'UTC', 'America/Los_Angeles']) {
      process.env.TZ = zone
      // 4 PM UTC is midnight in the Philippines.
      assert.equal(isCampaignActive(newYear, Date.parse('2026-12-30T15:59:59Z')), false, zone)
      assert.equal(isCampaignActive(newYear, Date.parse('2026-12-30T16:00:00Z')), true, zone)
      assert.equal(isCampaignActive(newYear, Date.parse('2027-01-02T15:59:59Z')), true, zone)
      assert.equal(isCampaignActive(newYear, Date.parse('2027-01-02T16:00:00Z')), false, zone)
    }
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  }
  const newYork = { ...newYear, timeZone: 'America/New_York' }
  assert.equal(isCampaignActive(newYork, Date.parse('2026-12-31T04:59:59Z')), false)
  assert.equal(isCampaignActive(newYork, Date.parse('2026-12-31T05:00:00Z')), true)
})

test('a campaign that is switched off never shows', () => {
  const now = manila('2027-01-01T12:00:00')
  for (const enabled of [false, undefined, 'true', 1]) assert.equal(isCampaignActive({ ...newYear, enabled }, now), false)
  assert.equal(activeCampaign([{ ...newYear, enabled: false }], 'home-hero', now), null)
  assert.equal(nextCampaignChange([{ ...newYear, enabled: false }], now), null)
})

test('a campaign with a mistake in it never shows and does not throw', () => {
  const now = manila('2027-01-01T12:00:00')
  const mistakes = [
    null, undefined, {}, { ...newYear, startsOn: '2027-02-30' }, { ...newYear, endsOn: 'soon' }, { ...newYear, endsOn: null },
    { ...newYear, startsOn: '2027-01-02', endsOn: '2026-12-31' }, { ...newYear, timeZone: 'Asia/Getafe' }, { ...newYear, timeZone: undefined },
  ]
  for (const campaign of mistakes) assert.equal(isCampaignActive(campaign, now), false)
  assert.equal(activeCampaign([...mistakes, newYear], 'home-hero', now), newYear)
  assert.equal(nextCampaignChange(mistakes, now), null)
})

test('only a campaign for the requested place is chosen, and the first one wins', () => {
  const now = manila('2027-01-01T12:00:00')
  const second = { ...newYear, id: 'second' }
  assert.equal(activeCampaign([newYear, second], 'home-hero', now), newYear)
  assert.equal(activeCampaign([second, newYear], 'home-hero', now), second)
  assert.equal(activeCampaign([newYear], 'another-place', now), null)
  assert.equal(activeCampaign([], 'home-hero', now), null)
})

test('an open page is told the exact moment to start and to stop', () => {
  const campaigns = [newYear]
  assert.equal(nextCampaignChange(campaigns, manila('2026-12-01T08:00:00')), manila('2026-12-31T00:00:00'))
  assert.equal(nextCampaignChange(campaigns, manila('2026-12-31T00:00:00')), manila('2027-01-03T00:00:00'))
  assert.equal(nextCampaignChange(campaigns, manila('2027-01-03T00:00:00')), null)
  // The clocks change in New York on March 14, 2027.
  const spring = { ...newYear, timeZone: 'America/New_York', startsOn: '2027-03-14', endsOn: '2027-03-14' }
  assert.equal(nextCampaignChange([spring], Date.parse('2027-03-01T00:00:00Z')), Date.parse('2027-03-14T05:00:00Z'))
  assert.equal(nextCampaignChange([spring], Date.parse('2027-03-14T05:00:00Z')), Date.parse('2027-03-15T04:00:00Z'))
})

test('every campaign is plain data with a different id', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(SEASONAL_CAMPAIGNS)), SEASONAL_CAMPAIGNS)
  assert.equal(new Set(SEASONAL_CAMPAIGNS.map(({ id }) => id)).size, SEASONAL_CAMPAIGNS.length)
})
