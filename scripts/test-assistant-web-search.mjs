// Live search of approved government websites: when it may run, what it sends,
// and which answers are shown. The providers, database and limits are replaced,
// so nothing here reaches the network.
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'

const server = '../server/src/services/'
const state = { docs: [], configuration: {}, provider: 'openai', throttled: new Set(), throttles: [], usage: [], requests: [], openai: [], anthropic: [], pageStatus: 200 }
const pool = {
  async execute(sql, params = []) {
    if (/FROM "ai_settings"/.test(sql)) return [[{ enabled: true, default_provider: state.provider, default_model: 'model-test', monthly_budget_usd: 0 }]]
    if (/FROM "ai_modules"/.test(sql)) return [[{ enabled: true, model: 'model-test', provider: state.provider, configuration: state.configuration }]]
    if (/FROM "ai_providers"/.test(sql)) return [['openai', 'anthropic', 'vercel_gateway'].map(key => ({ provider_key: key, enabled: true, selected_models: [], model_pricing: {} }))]
    if (/INSERT INTO ai_usage_events/.test(sql)) { state.usage.push(params); return [{}] }
    if (/FROM ai_knowledge_sources/.test(sql)) return [[]]
    if (/UPDATE "?ai_provider/.test(sql)) return [{}]
    throw new Error(`Unexpected SQL in test: ${sql}`)
  },
}
async function* replay(events) { yield* events }
mock.module(`${server}database.js`, { namedExports: { getCmsPool: async () => pool } })
mock.module('../server/src/config/index.js', { namedExports: { config: { get: () => 'test-key' } } })
mock.module(`${server}aiBudget.js`, { namedExports: { reserveAiRequest: async () => {} } })
mock.module(`${server}aiManagement.js`, { namedExports: { isAiOperationEnabled: async () => true } })
mock.module(`${server}aiKnowledgeBase.js`, { namedExports: { retrieveKnowledge: async () => state.docs } })
mock.module(`${server}trafficProtection.js`, { namedExports: { resolveClient: () => ({ value: 'visitor' }) } })
mock.module(`${server}authSecurity.js`, { namedExports: { actionThrottle: async (kind, _identity, limit) => { state.throttles.push([kind, limit]); return { allowed: !state.throttled.has(kind), retryAfter: 1 } } } })
mock.module(`${server}openAiClient.js`, { namedExports: { openAiClient: async () => ({ responses: { create: async request => {
  state.requests.push(request)
  const next = state.openai.shift()
  if (next instanceof Error) throw next
  return replay(next)
} } }) } })
mock.module('@anthropic-ai/sdk', { defaultExport: class { messages = { stream: request => {
  state.requests.push(request)
  const { events = [], message } = state.anthropic.shift()
  return Object.assign(replay(events), { finalMessage: async () => message })
} } } })
mock.module('../server/src/integrationHub/security.js', { namedExports: { safeRequest: async url => { if (state.pageStatus !== 200) throw Object.assign(new Error('page'), { providerStatus: state.pageStatus }); return { url } } } })
globalThis.fetch = async () => new Response('{"data":[]}', { status: 200 })

const { redactPersonalDetails, siteForUrl, sitesForQuestion, webSearchSettings } = await import(`${server}governmentSites.js`)
const { searchableSites, verifiedWebAnswer } = await import(`${server}assistantWebSearch.js`)
const { anthropicSearchAnswer, openAiSearchAnswer, searchWeb } = await import(`${server}aiProviders.js`)
const { streamResidentAnswer } = await import(`${server}aiResidentAssistant.js`)

const keys = (question, history) => sitesForQuestion(question, history).map(site => site.key)
const cannotVerify = /can’t verify|could not find enough/
const textStream = text => [{ type: 'response.output_text.delta', delta: text }, { type: 'response.completed', response: { model: 'model-test', usage: { input_tokens: 10, output_tokens: 5 } } }]
const searchCall = (...urls) => ({ type: 'web_search_call', action: { type: 'search', sources: urls.map(url => ({ url })) } })
const webStream = (text, url, status = 'completed') => {
  const link = `([site](${url}))`, body = `${text} ${link}`, start = body.indexOf(link)
  const call = searchCall(url)
  return [{ type: 'response.output_item.done', item: call }, { type: `response.${status}`, response: { status, model: 'model-test', usage: { input_tokens: 8000, output_tokens: 50 }, output: [call, { type: 'message', content: [{ type: 'output_text', text: body, annotations: [{ type: 'url_citation', url, title: 'NBI Clearance', start_index: start, end_index: body.length }] }] }] } }]
}
const NBI = 'https://nbi.gov.ph/clearance?utm_source=openai'
async function ask(question, setup = {}) {
  Object.assign(state, { docs: [], configuration: { webSearchEnabled: true }, provider: 'openai', throttled: new Set(), throttles: [], usage: [], requests: [], openai: [], anthropic: [], pageStatus: 200 }, setup)
  let raw = ''
  await streamResidentAnswer({ body: { question, language: 'en', history: setup.history } }, { set() {}, flushHeaders() {}, write: chunk => { raw += chunk }, end() {}, status() { return this }, json: body => { raw += JSON.stringify(body) } })
  const events = raw.trim().split('\n\n').map(frame => { const [event, data] = frame.split('\n'); return { event: event.slice(7), data: JSON.parse(data.slice(6)) } })
  const text = events.reduce((all, { event, data }) => event === 'delta' ? all + data.text : event === 'replace' ? data.text : all, '')
  return { events, text, sources: events.find(item => item.event === 'sources')?.data || [], phases: events.filter(item => item.event === 'status').map(item => item.data) }
}

test('questions are matched to the agencies they name', () => {
  assert.deepEqual(keys('How do I get an NBI clearance?'), ['nbi'])
  assert.deepEqual(keys('Do I register my business name with DTI or BIR?'), ['dti', 'bir'])
  assert.deepEqual(keys('What are the office hours of the treasurer?'), [])
  assert.deepEqual(keys('Mahal ko ang pag-ibig'), [], 'an ordinary word is not an agency')
})

test('Getafe matters are never searched, even beside an agency', () => {
  for (const question of ['How do I apply for a business permit?', 'Do I need DTI registration for a business permit?', 'Where do I get a cedula for my SSS?']) assert.deepEqual(keys(question), [], question)
})

test('a short follow-up keeps its subject and a longer question does not', () => {
  const history = [{ role: 'user', content: 'How do I get an NBI clearance?' }, { role: 'assistant', content: 'Apply online.' }]
  assert.deepEqual(keys('How much is it?', history), ['nbi'])
  assert.deepEqual(keys('What are the opening hours of the public market on Sundays and holidays?', history), [])
})

test('contact details and ID numbers are removed before a search', () => {
  const clean = redactPersonalDetails('I am juan@example.com, 0917 123 4567, SSS 34-1234567-8. Is the 2026 fee 1,500?')
  assert.doesNotMatch(clean, /juan|0917|4567|34-/)
  assert.match(clean, /2026 fee 1,500/)
})

test('only real pages of approved sites are accepted', () => {
  assert.equal(siteForUrl('https://www.nbi.gov.ph/a').key, 'nbi')
  for (const url of ['https://nbi.gov.ph.evil.example/', 'https://notnbi.gov.ph/', 'https://nbi.gov.ph@evil.example/', 'https://nbi.gov.ph:8443/', 'javascript:alert(1)', '']) assert.equal(siteForUrl(url), null, url)
})

test('an answer is refused unless every page it cites is approved', () => {
  const sites = sitesForQuestion('NBI')
  const answer = verifiedWebAnswer({ text: 'Apply online [1].', citations: [{ url: NBI, title: 'Clearance' }] }, sites)
  assert.deepEqual(answer.sources, [{ title: 'Clearance', url: 'https://nbi.gov.ph/clearance', type: 'Government website' }])
  assert.equal(verifiedWebAnswer({ text: 'Apply online.', citations: [] }, sites), null)
  assert.equal(verifiedWebAnswer({ text: 'A [1]. B [2].', citations: [{ url: NBI }, { url: 'https://example.com/' }] }, sites), null)
})

test('search is off by default and untested sites are not preselected', () => {
  const settings = webSearchSettings({})
  assert.equal(settings.enabled, false)
  assert.ok(settings.sites.every(site => site.tested))
  assert.deepEqual(webSearchSettings({ webSearchSites: ['dfa', 'unknown'] }).sites.map(site => site.key), ['dfa'])
})

test('OpenAI citations become markers and invented ones are dropped', () => {
  const result = openAiSearchAnswer([{ type: 'message', content: [{ type: 'output_text', text: 'Let me search.' }] }, searchCall(), { type: 'message', content: [{ type: 'output_text', text: 'Bring an ID [7]. ([nbi](https://nbi.gov.ph/a)) Pay the fee.', annotations: [{ type: 'url_citation', url: 'https://nbi.gov.ph/a', title: 'A', start_index: 18, end_index: 48 }, { type: 'url_citation', url: 'https://nbi.gov.ph/b', title: 'B', start_index: 49, end_index: 60 }] }] }])
  assert.doesNotMatch(result.text, /search|\[7\]|https?:/)
  assert.equal(result.citations.length, 2)
  assert.equal((result.text.match(/\[\d\]/g) || []).length, 2)
})

test('a link inside a sentence keeps its words', () => {
  const answer = text => openAiSearchAnswer([{ type: 'message', content: [{ type: 'output_text', text, annotations: [] }] }]).text
  assert.equal(answer('Apply through the [SSS website](https://www.sss.gov.ph/a):'), 'Apply through the SSS website [1]:')
  assert.equal(answer('Pumunta sa **BNRS** sa [bnrs.dti.gov.ph](https://bnrs.dti.gov.ph/) at piliin ito.'), 'Pumunta sa **BNRS** sa bnrs.dti.gov.ph [1] at piliin ito.')
  assert.equal(answer('Bring an ID. [a.gov.ph](https://a.gov.ph/1)'), 'Bring an ID. [1]')
  assert.equal(answer('Bring an ID. ([a.gov.ph](https://a.gov.ph/1), [b.gov.ph](https://b.gov.ph/2))'), 'Bring an ID. [1], [2]')
})

test('one page is listed once, with or without a final slash', () => {
  const answer = verifiedWebAnswer({ text: 'A [1]. B [2].', citations: [{ url: 'https://nbi.gov.ph/a/' }, { url: 'https://nbi.gov.ph/a' }] }, sitesForQuestion('NBI'))
  assert.equal(answer.text, 'A [1]. B [1].')
  assert.equal(answer.sources.length, 1)
})

test('test sites and embassies abroad are not approved', () => {
  assert.equal(siteForUrl('https://philhealth.gov.ph/a').key, 'philhealth')
  for (const host of ['staging-bnrs.dti.gov.ph', 'test.sss.gov.ph', 'uat2.bir.gov.ph']) assert.equal(siteForUrl(`https://${host}/a`), null, host)
  for (const host of ['bnrs.dti.gov.ph', 'bnrs-helpdesk.dti.gov.ph', 'contest.dilg.gov.ph']) assert.ok(siteForUrl(`https://${host}/a`), host)
  // The second PhilHealth address is shown as the main one.
  const answer = verifiedWebAnswer({ text: 'A [1].', citations: [{ url: 'https://www.wip.philhealth.gov.ph/members/' }] }, sitesForQuestion('PhilHealth'))
  assert.equal(answer.sources[0].url, 'https://www.philhealth.gov.ph/members/')
  assert.equal(siteForUrl('https://consular.dfa.gov.ph/adult-new/').key, 'dfa')
  assert.equal(siteForUrl('https://manamape.dfa.gov.ph/a'), null)
})

test('an answer citing a removed page is refused, a blocked page is not', async () => {
  const question = 'How do I get an NBI clearance?'
  assert.match((await ask(question, { pageStatus: 404, openai: [webStream('Apply online.', NBI)] })).text, cannotVerify)
  assert.equal((await ask(question, { pageStatus: 403, openai: [webStream('Apply online.', NBI)] })).text, 'Apply online. [1]')
})

test('Claude citations follow the passage they support', () => {
  const result = anthropicSearchAnswer([{ type: 'text', text: 'I will search.' }, { type: 'web_search_tool_result', content: [] }, { type: 'text', text: 'Bring an ID', citations: [{ type: 'web_search_result_location', url: 'https://nbi.gov.ph/a', title: 'A' }] }, { type: 'text', text: '.' }])
  assert.deepEqual(result, { text: 'Bring an ID [1].', citations: [{ url: 'https://nbi.gov.ph/a', title: 'A' }] })
})

test('Claude searches are limited, and a paused turn is continued', async () => {
  const usage = { input_tokens: 5, output_tokens: 5, server_tool_use: { web_search_requests: 1 } }
  const found = { type: 'web_search_tool_result', content: [{ url: 'https://nbi.gov.ph/a' }] }
  state.requests = []
  state.anthropic = [
    { events: [{ type: 'content_block_start', content_block: found }], message: { content: [found], stop_reason: 'pause_turn', usage } },
    { message: { content: [{ type: 'text', text: 'Yes.', citations: [{ type: 'web_search_result_location', url: 'https://nbi.gov.ph/a', title: 'A' }] }], stop_reason: 'end_turn', usage } },
  ]
  const reported = []
  const result = await searchWeb('anthropic', { model: 'm', maxOutputTokens: 2000, input: 'NBI?', domains: ['nbi.gov.ph'], maxSearches: 2, onResults: urls => reported.push(...urls) })
  assert.equal(result.text, 'Yes. [1]')
  assert.equal(result.usage.webSearches, 2)
  assert.deepEqual(reported, ['https://nbi.gov.ph/a'])
  assert.deepEqual([state.requests[0].tools[0].allowed_domains, state.requests[0].tools[0].max_uses], [['nbi.gov.ph'], 2])
  assert.deepEqual(state.requests[1].messages.at(-1), { role: 'assistant', content: [found] })
})

test('with no portal record, the agency website answers and is cited', async () => {
  const result = await ask('How do I get an NBI clearance? My number is 09171234567', { openai: [webStream('Apply online.', NBI)] })
  assert.equal(result.text, 'Apply online. [1]')
  assert.deepEqual(result.sources, [{ title: 'NBI Clearance', url: 'https://nbi.gov.ph/clearance', type: 'Government website' }])
  assert.deepEqual(result.phases.filter(item => item.phase === 'government')[0].sites, [{ key: 'nbi', name: 'NBI' }])
  const [request] = state.requests
  assert.deepEqual(request.tools[0].filters, { allowed_domains: ['nbi.gov.ph'] })
  assert.equal(request.max_tool_calls, 2)
  assert.doesNotMatch(JSON.stringify(request), /09171234567/)
  assert.ok(state.usage.some(params => params[7] === 0.01), 'the search fee is recorded')
})

test('the portal goes first, and its "cannot verify" reply is not flashed', async () => {
  const docs = [{ title: 'Offices', url: '/departments', type: 'Offices', text: 'Offices', sourceKey: 'municipal_departments' }]
  const answered = await ask('What is NBI clearance used for?', { docs, openai: [textStream('The portal explains it [1].')] })
  assert.equal(answered.text, 'The portal explains it [1].')
  assert.equal(state.requests.length, 1, 'no search when the portal answered')
  const decline = (await ask('NBI clearance?')).text
  assert.match(decline, cannotVerify)
  const searched = await ask('NBI clearance?', { docs, openai: [textStream(decline), webStream('Apply online.', NBI)] })
  assert.equal(searched.text, 'Apply online. [1]')
  assert.ok(!searched.events.some(item => cannotVerify.test(item.data.text || '')))
})

test('switched off, over a limit, or on another provider, nothing is searched', async () => {
  for (const setup of [{ configuration: {} }, { throttled: new Set(['ai-web-search-day']) }, { throttled: new Set(['ai-web-search-visitor-day']) }, { provider: 'vercel_gateway' }]) {
    const result = await ask('How do I get an NBI clearance?', setup)
    assert.match(result.text, cannotVerify)
    assert.equal(state.requests.length, 0)
  }
})

test('a model that cannot use the site list never searches', () => {
  const route = model => ({ providerKey: 'openai', model, configuration: { webSearchEnabled: true } })
  assert.deepEqual(searchableSites(route('gpt-4.1-mini'), 'NBI clearance', []), [])
  assert.equal(searchableSites(route('gpt-6-luna'), 'NBI clearance', []).length, 1)
})

test('local and unrelated questions are not searched', async () => {
  for (const question of ['How do I apply for a business permit?', 'Who won the game last night?']) { await ask(question); assert.equal(state.requests.length, 0, question) }
})

test('a failed, unfinished or unapproved result falls back to the usual reply', async () => {
  for (const next of [Object.assign(new Error('down'), { status: 500 }), webStream('Half', NBI, 'incomplete'), webStream('Wrong site.', 'https://example.com/')]) {
    const result = await ask('How do I get an NBI clearance?', { openai: [next] })
    assert.match(result.text, cannotVerify)
    assert.ok(result.sources.every(source => source.url.startsWith('/')))
    assert.equal(result.events.at(-1).event, 'done')
  }
})

test('a known test site is left out of the OpenAI search', async () => {
  await ask('How do I register a DTI business name?', { openai: [webStream('Apply online.', NBI)] })
  assert.deepEqual(state.requests.at(-1).tools[0].filters, { allowed_domains: ['dti.gov.ph'], blocked_domains: ['staging-bnrs.dti.gov.ph'] })
})
