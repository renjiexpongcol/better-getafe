import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarOccurrences, registerCalendarRoutes, validateRange } from '../server/src/services/calendarRoutes.js'

test('calendar range defaults to the Manila month and caps requests at 93 days', () => {
  const range = validateRange({ start: '2027-02-01', end: '2027-02-28' })
  assert.deepEqual(range, { start: '2027-02-01', end: '2027-02-28' })
  assert.throws(() => validateRange({ start: '2027-01-01', end: '2027-04-05' }), /93 days/)
  assert.throws(() => validateRange({ start: '2027-02-30', end: '2027-03-01' }), /valid calendar range/)
})

test('yearly fixed date records expand and preserve multi-day duration', () => {
  const items = calendarOccurrences({ id:'foundation', start_date:'2027-10-12', end_date:'2027-10-13', recurrence:{frequency:'yearly',month:10,day:12} }, '2028-10-01', '2028-10-31')
  assert.equal(items.length, 1)
  assert.equal(items[0].start_date, '2028-10-12')
  assert.equal(items[0].end_date, '2028-10-13')
})

test('last Saturday recurrence follows the calendar instead of repeating a fixed date', () => {
  const items = calendarOccurrences({ id:'fiesta', start_date:'2027-01-30', end_date:'2027-01-30', recurrence:{frequency:'yearly',month:1,weekday:6,ordinal:-1} }, '2028-01-01', '2028-01-31')
  assert.equal(items.length, 1)
  assert.equal(items[0].start_date, '2028-01-29')
})

test('records outside a requested window are omitted', () => {
  const items = calendarOccurrences({ id:'fixed', start_date:'2027-01-01', end_date:'2027-01-01', recurrence:{frequency:'yearly',month:1,day:1} }, '2027-03-01', '2027-03-31')
  assert.deepEqual(items, [])
})

test('every admin calendar route runs behind the CMS session middleware', () => {
  const routes = []
  const app = Object.fromEntries(['get', 'post', 'patch', 'delete'].map(method => [method, (path, ...handlers) => routes.push({ method, path, handlers })]))
  const admin = () => {}
  registerCalendarRoutes(app, { admin })
  const adminRoutes = routes.filter(route => route.path.startsWith('/api/admin/'))
  assert.equal(adminRoutes.length, 8)
  for (const route of adminRoutes) assert.equal(route.handlers[0], admin, `${route.method.toUpperCase()} ${route.path} must run the admin middleware first`)
  for (const route of routes.filter(route => route.path.startsWith('/api/public/'))) assert.notEqual(route.handlers[0], admin)
  assert.throws(() => registerCalendarRoutes(app), /admin session middleware/)
})
