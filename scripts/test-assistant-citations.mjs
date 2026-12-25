import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { citationsForAnswer, citedNumbers } from '../server/src/services/assistantCitations.js'

const read = name => readFile(new URL(name, import.meta.url), 'utf8')

const retrieved = [
  { title: 'Municipal Treasury Office', url: '/departments/treasury', type: 'Municipal Offices' },
  { title: "Municipal Assessor's Office", url: '/departments/assessor', type: 'Municipal Offices' },
  { title: 'Office of the Municipal Mayor', url: '/departments/mayor', type: 'Municipal Offices' },
  { title: 'Business Permit Application', url: '/services/e-services/business-permit', type: 'Municipal Services' },
]

test('a conversational answer shows no sources at all', () => {
  // The reported bug: "are you an AI?" retrieved five offices and listed them
  // under an answer that never used any of them.
  const result = citationsForAnswer('Yes, I am an AI here to help you with information about Getafe’s municipal services.', retrieved)
  assert.deepEqual(result.citations, [])
  assert.equal(result.hasRelevantSources, false)
})

test('only the cited excerpts are shown, not everything retrieved', () => {
  const result = citationsForAnswer('You apply at the Treasury Office [1]. Bring a filled-in form [4].', retrieved)
  assert.deepEqual(result.citations.map(item => item.title), ['Municipal Treasury Office', 'Business Permit Application'])
  assert.equal(result.hasRelevantSources, true)
})

test('markers are renumbered so they still name the right source', () => {
  // [4] becomes [2] once the two uncited offices between them are dropped.
  const result = citationsForAnswer('Pay here [1]. Apply here [4].', retrieved)
  assert.equal(result.text, 'Pay here [1]. Apply here [2].')
  assert.equal(result.citations[1].url, '/services/e-services/business-permit')
})

test('a marker pointing at nothing is removed rather than left dangling', () => {
  const result = citationsForAnswer('The office opens at eight [9].', retrieved)
  assert.deepEqual(result.citations, [])
  assert.equal(result.text, 'The office opens at eight.')
})

test('grouped and repeated markers resolve correctly', () => {
  assert.deepEqual([...citedNumbers('a [1][2] b [3, 4]')], [1, 2, 3, 4])
  const result = citationsForAnswer('Both offices help [1][3]. The first also collects fees [1].', retrieved)
  assert.equal(result.citations.length, 2)
  assert.equal(result.text, 'Both offices help [1][2]. The first also collects fees [1].')
})

test('duplicate pages collapse into one citation', () => {
  const duplicates = [
    { title: 'Business Permit', url: '/services/business-permit', type: 'Municipal Services' },
    { title: 'Business Permit (continued)', url: '/services/business-permit', type: 'Municipal Services' },
  ]
  const result = citationsForAnswer('Requirements are listed [1] along with the fees [2].', duplicates)
  assert.equal(result.citations.length, 1)
  assert.equal(result.text, 'Requirements are listed [1] along with the fees [1].')
})

test('a citation must point somewhere the resident can open', () => {
  const unsafe = [
    { title: 'Injected', url: 'javascript:alert(1)', type: 'x' },
    { title: 'Protocol relative', url: '//evil.example', type: 'x' },
    // A browser reads the backslash as a host separator, so this leaves the site.
    { title: 'Backslash host', url: '/\\evil.example', type: 'x' },
    { title: 'Insecure', url: 'http://example.com', type: 'x' },
    { title: 'Real page', url: 'https://www.bettergetafe.app/news/update', type: 'News' },
  ]
  const result = citationsForAnswer('a [1] b [2] c [3] d [4] e [5]', unsafe)
  assert.deepEqual(result.citations.map(item => item.url), ['https://www.bettergetafe.app/news/update'])
})

test('a written referral keeps its source without needing a marker', () => {
  // The emergency path is composed in code, not generated, so there is no
  // model marker to read; the directory link must still appear.
  const directory = [{ title: 'Official Emergency Hotlines', url: '/emergency-hotlines', type: 'Municipal directory' }]
  const result = citationsForAnswer('For urgent help, use the verified public contacts below.', directory, { required: false })
  assert.equal(result.citations.length, 1)
  assert.equal(result.hasRelevantSources, true)
})

test('sources are sent from the validated citations, never from retrieval', async () => {
  const source = await read('../server/src/services/aiResidentAssistant.js')
  assert.match(source, /citationsForAnswer\(responseText, retrieved/, 'display must be decided from the finished answer')
  assert.ok(!/let sources = docs\.map/.test(source), 'retrieval must not populate the displayed sources')
})

test('the prompt tells the model a marker means it used that excerpt', async () => {
  const source = await read('../server/src/services/aiResidentAssistant.js')
  assert.match(source, /A marker states that you took the fact from that excerpt/)
  assert.match(source, /Some questions need no source at all/, 'conversational questions must be allowed to cite nothing')
})
