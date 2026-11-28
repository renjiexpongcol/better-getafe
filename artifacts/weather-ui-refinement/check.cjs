const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve('artifacts/weather-ui-refinement');
fs.mkdirSync(out, { recursive: true });
let temperature = 27;
let missingMetrics = false;
const base = Math.floor(Date.now() / 3600000) * 3600;
const location = { name: 'Getafe', municipality: 'Getafe', province: 'Bohol', latitude: 10.8, longitude: 124.1, timezone: 'Asia/Manila' };
const hours = Array.from({ length: 12 }, (_, i) => ({
  time: base + i * 3600, temperature: 27 - Math.max(0, i - 2) * .4, feelsLike: 28 - Math.max(0, i - 2) * .35,
  code: i < 7 ? 0 : 2, condition: i < 7 ? 'Clear' : 'Partly cloudy', description: i < 7 ? 'Clear skies' : 'Partly cloudy', isDay: i >= 8,
  precipitationProbability: i === 3 ? 68 : Math.max(0, 20 - i), precipitation: i === 3 ? 2.4 : i === 4 ? .6 : 0,
  humidity: 76 + i, cloudCover: i < 7 ? 5 : 45, pressure: 1008.2 - i * .15, visibility: 10000,
  windSpeed: 2.1 + i * .1, windGust: 4.2 + i * .15, windDirection: 'NE', windDegrees: 45,
}));
const daily = Array.from({ length: 7 }, (_, i) => ({ date: new Date(Date.now() + i * 86400000).toISOString().slice(0, 10), code: i % 2 ? 2 : 0, condition: i % 2 ? 'Partly cloudy' : 'Clear', temperatureMax: 30 + i % 3, temperatureMin: 24 + i % 2, precipitationProbabilityMax: i * 8, humidity: 78, windSpeed: 2.5 }));
const nowSeconds = Math.floor(Date.now() / 1000);
function dataFor(url, kind) {
  const selected = new URL(url).searchParams.get('name');
  const loc = selected && selected !== 'Getafe' ? { ...location, name: selected, municipality: selected } : location;
  const current = { temperature, feelsLike: 29, code: 0, condition: 'Clear', description: 'Clear skies', isDay: false, modelValidAt: base, sunrise: base - 12 * 3600, sunset: base - 2 * 3600, humidity: 76, visibility: 10000, pressure: 1008.25, dewPoint: 22.5, uvIndex: 0, windSpeed: 2.3, windDirection: 'NE', windDegrees: 45, windGust: 4.5, precipitation: 0, rain: 0, precipitationProbability: 18 };
  if (missingMetrics) for (const key of ['humidity','visibility','pressure','dewPoint','uvIndex','windSpeed','windDirection','windDegrees','windGust','precipitation','rain','precipitationProbability']) current[key] = null;
  return { location: loc, current, hourly: hours, daily, astronomy: { sunrise: base - 12 * 3600, sunset: base - 2 * 3600, daylightDuration: 36000, moonPhase: .75, moonIllumination: 51, moonrise: base + 3 * 3600, moonset: base + 15 * 3600 }, airQuality: { index: 2, pm25: 6, pm10: 12, ozone: 22 }, providers: { name: 'Open-Meteo', sources: ['Open-Meteo'], type: 'model_forecast' }, fetchedAt: nowSeconds, stale: false, status: 'available', alerts: [] };
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/public/weather/**', async route => {
    const url = route.request().url();
    if (url.includes('/locations?')) {
      const query = new URL(url).searchParams.get('q') || '';
      return route.fulfill({ json: { locations: query.toLowerCase().includes('tagbilaran') ? [{ ...location, name: 'Tagbilaran City', municipality: 'Tagbilaran City', latitude: 9.65, longitude: 123.85 }] : [] } });
    }
    const kind = new URL(url).pathname.split('/').at(-1);
    const value = dataFor(url, kind);
    if (kind === 'current') return route.fulfill({ json: { ...value, hourly: undefined, daily: undefined } });
    if (kind === 'hourly') return route.fulfill({ json: { location: value.location, providers: value.providers, fetchedAt: value.fetchedAt, stale: false, hourly: value.hourly } });
    if (kind === 'forecast') return route.fulfill({ json: { location: value.location, providers: value.providers, fetchedAt: value.fetchedAt, stale: false, daily: value.daily, astronomy: value.astronomy, airQuality: value.airQuality } });
    if (kind === 'advisories') return route.fulfill({ json: { status: 'available', alerts: [], source: 'DOST-PAGASA' } });
    if (kind === 'bulletin') return route.fulfill({ json: { status: 'unavailable' } });
    return route.fulfill({ json: value });
  });
  await page.addInitScript(() => localStorage.setItem('getafe-cookie-cache-preferences-v2', JSON.stringify({ essential: true, acknowledged: true, consentVersion: 3 })));
  await page.clock.install({ time: new Date() });
  const url = 'http://127.0.0.1:5174/weather';
  const dims = async () => page.locator('.weather-dashboard > .weather-current, .weather-dashboard > .weather-hourly').evaluateAll(nodes => nodes.map(node => ({height: node.getBoundingClientRect().height, width: node.getBoundingClientRect().width})));
  const equalRow = async label => { const [a,b] = await dims(); assert.ok(a && b, `${label}: both main cards render`); assert.ok(Math.abs(a.height-b.height) < 1.1, `${label}: card heights match (${a.height}px, ${b.height}px)`); return [a,b]; };
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByText('More current details').waitFor();
  const cookieClose = page.getByRole('button', { name: 'Close cookie and cache settings' });
  if (await cookieClose.count()) await cookieClose.click();
  const styles = await page.addStyleTag({ content: `
    .weather-dashboard { grid-template-columns:minmax(280px,.42fr) minmax(0,1fr); align-items:start; gap:12px; }
    .weather-page .weather-current { display:grid; grid-template-columns:minmax(0,1fr); align-content:start; justify-items:center; text-align:center; }
    .weather-current-topline,.weather-current-summary { width:auto; }
    .weather-page .weather-location { justify-content:center; }
    .weather-current-metrics { grid-template-columns:1fr; }
  ` });
  await page.screenshot({ path: path.join(out, 'before-desktop.png'), fullPage: true });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.weather-featured-row').first().waitFor();
  await page.locator('.weather-locations').screenshot({ path: path.join(out, 'after-location-board.png') });
  assert.equal(await page.locator('.weather-current-summary .weather-icon').getAttribute('data-weather-icon'), 'clear nighttime sky', 'current icon follows nighttime isDay');
  let [a,b] = await equalRow('collapsed');
  await page.screenshot({ path: path.join(out, 'after-desktop-collapsed.png'), fullPage: true });
  await page.getByText('More current details').click();
  await equalRow('current details expanded');
  await page.locator('.weather-hour-cell').nth(1).click();
  await equalRow('both details expanded');
  assert.equal(await page.locator('.weather-current').locator('details').getAttribute('open'), '', 'current details remain independently open');
  assert.equal(await page.locator('.weather-hour-details').count(), 1, 'selected-hour details remain inline');
  await page.screenshot({ path: path.join(out, 'after-desktop-expanded.png'), fullPage: true });
  const strip = page.locator('.weather-hourly-scroll');
  await strip.evaluate(el => { el.scrollLeft = 90 });
  await page.locator('.weather-hour-cell').nth(2).click();
  assert.ok(await strip.evaluate(el => el.scrollLeft >= 80), 'switching forecast hours preserves horizontal scroll');
  await page.getByRole('tab', { name: 'Rain' }).click();
  assert.match(await page.locator('.weather-chart').getAttribute('aria-label'), /millimeters/i, 'rainfall bars use a distinct documented axis');
  assert.equal(await page.locator('.weather-chart-axis-unit').filter({ hasText: 'mm' }).count(), 1, 'rain chart labels the rainfall axis in mm');
  await page.locator('.weather-hour-cell').nth(2).click();
  assert.equal(await page.locator('.weather-hour-details').count(), 0, 'clicking selected hour closes inline details');
  temperature = 28;
  await page.clock.fastForward(5 * 60 * 1000);
  await page.waitForFunction(() => document.querySelector('.weather-temp')?.textContent.trim().startsWith('28'));
  await equalRow('automatic weather refresh');
  await page.setViewportSize({ width: 820, height: 1100 });
  await equalRow('tablet');
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileCards = await page.locator('.weather-dashboard > .weather-current, .weather-dashboard > .weather-hourly').evaluateAll(nodes => nodes.map(node => ({top: node.getBoundingClientRect().top, height: node.getBoundingClientRect().height})));
  assert.ok(mobileCards[1].top > mobileCards[0].top + mobileCards[0].height, 'mobile cards stack with natural heights');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'mobile page has no horizontal overflow');
  await page.screenshot({ path: path.join(out, 'after-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  for (const [zoom, width] of [[100, 1440], [125, 1152], [150, 960], [200, 720]]) {
    await page.setViewportSize({ width, height: 1100 });
    if (width > 780) await equalRow(`zoom ${zoom}%`);
    else {
      const cards = await page.locator('.weather-dashboard > .weather-current, .weather-dashboard > .weather-hourly').evaluateAll(nodes => nodes.map(node => ({top:node.getBoundingClientRect().top, bottom:node.getBoundingClientRect().bottom})));
      assert.ok(cards[1].top >= cards[0].bottom, `zoom ${zoom}% stacks main cards`);
    }
    const weatherWidth = await page.locator('.weather-page').evaluate(el => ({scroll:el.scrollWidth, client:el.clientWidth}));
    assert.ok(weatherWidth.scroll <= weatherWidth.client + 2, `zoom ${zoom}% weather page has no horizontal overflow`);
    const documentWidth = await page.evaluate(() => ({scroll:document.documentElement.scrollWidth, client:document.documentElement.clientWidth}));
    assert.ok(documentWidth.scroll <= documentWidth.client + 2, `zoom ${zoom}% whole page has no horizontal overflow`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole('button', { name: 'See more' }).click();
  await page.getByLabel('Search barangay, municipality, or city').fill('Tagbilaran');
  await page.getByRole('button', { name: 'Tagbilaran City' }).click();
  await page.getByRole('heading', { name: 'Tagbilaran City' }).waitFor();
  assert.equal(await page.locator('.weather-modal-heading .weather-icon').getAttribute('data-weather-icon'), 'clear nighttime sky', 'location modal uses selected location time and icon');
  await page.keyboard.press('Escape');
  missingMetrics = true;
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Clear skies').first().waitFor();
  assert.equal(await page.locator('.weather-current-metrics').count(), 0, 'missing current metrics render without empty tiles');
  assert.equal(errors.length, 0, `no browser errors: ${errors.join('; ')}`);
  console.log(JSON.stringify({ result: 'passed', screenshots: fs.readdirSync(out).filter(name => name.endsWith('.png')), viewportChecks: ['desktop','tablet','mobile','100% zoom','125% zoom','150% zoom','200% zoom'], interactionChecks: ['current expansion','hour expansion','simultaneous expansion','switch hours','close selected hour','chart metric switch','automatic weather refresh','location modal','missing current metrics'], browserErrors: errors.length }, null, 2));
  await browser.close();
})().catch(error => { console.error(error); process.exitCode = 1; });














