import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthTabSync, AUTH_LOGOUT_STORAGE_KEY } from '../src/services/authTabSync.js'

function browserTab() {
  const target = new globalThis.EventTarget()
  target.localStorage = { values: new Map(), setItem(key, value) { this.values.set(key, value) } }
  target.BroadcastChannel = globalThis.BroadcastChannel
  return target
}

test('logout in one browser tab notifies other tabs through BroadcastChannel', async t => {
  const first = browserTab()
  const second = browserTab()
  let firstLogouts = 0
  let secondLogouts = 0
  const firstSync = createAuthTabSync(() => firstLogouts++, first)
  const secondSync = createAuthTabSync(() => secondLogouts++, second)
  t.after(() => { firstSync.close(); secondSync.close() })

  firstSync.publishLogout()
  await new Promise(resolve => setTimeout(resolve, 30))

  assert.equal(firstLogouts, 0)
  assert.equal(secondLogouts, 1)
  assert.ok(first.localStorage.values.has(AUTH_LOGOUT_STORAGE_KEY))
})

test('logout storage events synchronize tabs when BroadcastChannel is unavailable', t => {
  const first = browserTab()
  const second = browserTab()
  second.BroadcastChannel = undefined
  let remoteLogouts = 0
  const firstSync = createAuthTabSync(() => {}, first)
  const secondSync = createAuthTabSync(() => remoteLogouts++, second)
  t.after(() => { firstSync.close(); secondSync.close() })

  const event = new globalThis.Event('storage')
  Object.assign(event, { key: AUTH_LOGOUT_STORAGE_KEY, newValue: '123' })
  second.dispatchEvent(event)

  assert.equal(remoteLogouts, 1)
})
