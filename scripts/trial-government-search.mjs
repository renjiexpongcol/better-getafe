// Tries the assistant's government website search with real questions, so an
// administrator can see which agencies give useful answers before enabling them.
//
//   node scripts/trial-government-search.mjs openai <model>
//   node scripts/trial-government-search.mjs anthropic <model>
//   node scripts/trial-government-search.mjs openai <model> dti,dfa   (only these)
//
// It uses OPENAI_API_KEY or ANTHROPIC_API_KEY from the environment and is billed
// by that provider: up to 2 searches for each question, plus tokens. It is not
// part of the test suite and does not touch the database or the daily limits.
//
// The first agency is tried alone. If the provider refuses that request, its
// reason is shown and the remaining questions are not sent.
import { generate, searchWeb } from '../server/src/services/aiProviders.js'
import { GOVERNMENT_SITES, siteForUrl } from '../server/src/services/governmentSites.js'
import { hasMissingPage, verifiedWebAnswer } from '../server/src/services/assistantWebSearch.js'

const [provider, model, only] = process.argv.slice(2)
const SITES = only ? GOVERNMENT_SITES.filter(site => only.toLowerCase().split(',').includes(site.key)) : GOVERNMENT_SITES
if (!SITES.length) { console.error(`Choose from: ${GOVERNMENT_SITES.map(site => site.key).join(', ')}`); process.exit(1) }
const keyName = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' }[provider]
if (!keyName || !model) { console.error('Usage: node scripts/trial-government-search.mjs <openai|anthropic> <model>'); process.exit(1) }
if (!process.env[keyName]) { console.error(`Set ${keyName} in this terminal first.`); process.exit(1) }

const QUESTIONS = {
  dilg: 'What is the Seal of Good Local Governance from DILG?', dti: 'Paano mag-register ng business name sa DTI?', bir: 'Unsaon pagkuha og TIN number sa BIR?',
  sss: 'How do I apply for an SSS number?', philhealth: 'Paano magparehistro sa PhilHealth?', dswd: 'Who can apply for DSWD assistance to individuals in crisis?',
  nbi: 'Unsa ang requirements sa NBI clearance?', pagasa: 'What does each PAGASA wind signal mean?', psa: 'How do I request a PSA birth certificate?',
  doh: 'What vaccines does DOH give to children for free?', dfa: 'What are the requirements for a new passport?', lto: 'How do I renew an LTO driver’s license?', pagibig: 'Paano mag-apply ng Pag-IBIG housing loan?',
}
// The app hides provider messages from residents; whoever runs this needs them.
// Anything that looks like an API key is removed.
const providerFetch = globalThis.fetch
const refusal = async response => {
  const { error } = await response.json().catch(() => ({}))
  const message = String(error?.message || 'No reason given.').replace(/\bsk-\S+/g, '[key removed]').slice(0, 500)
  return `${response.status} ${message}${error?.param ? ` (setting: ${error.param})` : ''}`
}
let refused = null
globalThis.fetch = async (url, init) => {
  const response = await providerFetch(url, init)
  if (!response.ok && init?.method?.toUpperCase() === 'POST') refused = { url, init, reason: await refusal(response.clone()) }
  return response
}

// Repeats a refused OpenAI request with one setting changed at a time, to show
// which one it objects to. A version that is accepted may cost one search.
async function diagnose({ url, init }) {
  const body = JSON.parse(init.body)
  const without = name => { const next = { ...body }; delete next[name]; return next }
  const tool = change => ({ ...body, tools: [{ ...body.tools[0], ...change }] })
  const versions = {
    'no web search at all': { model: body.model, input: 'Say OK.', max_output_tokens: 16 },
    'without the site list': tool({ filters: undefined }),
    'without the location': tool({ user_location: undefined }),
    'without the search limit': without('max_tool_calls'),
    'without forced search': without('tool_choice'),
    'without the page list': without('include'),
    'without streaming': without('stream'),
    'on gpt-6-luna': { ...body, model: 'gpt-6-luna' },
  }
  const lines = await Promise.all(Object.entries(versions).map(async ([name, version]) => {
    try {
      const response = await providerFetch(url, { ...init, body: JSON.stringify(version), signal: AbortSignal.timeout(35000) })
      if (!response.ok) return `  REFUSED   ${name}: ${await refusal(response)}`
      await response.body?.cancel()
      return `  ACCEPTED  ${name}`
    } catch (error) { return `  ERROR     ${name}: ${error.name}` }
  }))
  console.log(`\nSame request with one change:\n${lines.join('\n')}`)
}

const trial = async site => {
  const started = Date.now()
  try {
    const result = await searchWeb(provider, { model, input: QUESTIONS[site.key], domains: site.domains, blockedDomains: site.blocked, maxSearches: 2, maxOutputTokens: 2000, reserve: false, signal: AbortSignal.timeout(35000), instructions: `Use web search to answer from the official ${site.name} website, in the language of the question, in under 100 words. Cite the page for every fact. If the pages do not answer it, reply only: NO ANSWER` })
    const answer = verifiedWebAnswer(result, [site])
    if (answer && await hasMissingPage(answer.sources)) return { site, ok: false, seconds: (Date.now() - started) / 1000, searches: result.usage.webSearches, detail: `Not shown: a page it cites no longer exists.\n${answer.sources.map(source => `  ${source.url}`).join('\n')}` }
    return { site, ok: Boolean(answer), seconds: (Date.now() - started) / 1000, searches: result.usage.webSearches, detail: answer ? `${answer.text}\n${answer.sources.map((source, index) => `  [${index + 1}] ${source.url}`).join('\n')}` : `No answer with an approved source.\n  It said: ${result.text.replace(/\s+/g, ' ').slice(0, 300)}\n  It cited: ${result.citations.map(item => `${item.url}${siteForUrl(item.url, [site]) ? '' : ' (not approved)'}`).join('\n            ') || 'nothing'}` }
  } catch (error) { return { site, ok: false, seconds: (Date.now() - started) / 1000, searches: error.usage?.webSearches || 0, detail: `Failed: ${error.message}` } }
}
const first = await trial(SITES[0])
if (!first.ok && refused) {
  console.log(`\nThe provider refused the request, so the other questions were not sent.\nReason: ${refused.reason}`)
  if (provider === 'openai' && refused.reason.startsWith('400')) await diagnose(refused)
  process.exit(1)
}
const results = [first]
// An ordinary answer at the assistant's usual 700-token limit, to show that the
// model finishes it.
const chat = only ? null : await generate(provider, { model, reserve: false, maxOutputTokens: 700, instructions: 'You help residents of a Philippine town. Answer in under 150 words, with a short numbered list.', input: 'What should I prepare before visiting the municipal hall to request a document?' })
  .then(reply => `${['completed', 'end_turn'].includes(reply.stopReason) ? 'COMPLETE' : 'CUT OFF'}  (${reply.usage.outputTokens} tokens used)\n${reply.text}`, error => `FAILED  ${error.message}`)
// A few at a time keeps this within ordinary provider rate limits.
for (let index = 1; index < SITES.length; index += 4) results.push(...await Promise.all(SITES.slice(index, index + 4).map(trial)))
if (chat) console.log(`\nORDINARY ANSWER  ${chat}`)
for (const { site, ok, seconds, searches, detail } of results) console.log(`\n${ok ? 'ANSWERED' : 'NO ANSWER'}  ${site.name}  (${seconds.toFixed(1)}s, ${searches} searches)\n${QUESTIONS[site.key]}\n${detail}`)
console.log(`\n${results.filter(item => item.ok).length} of ${results.length} agencies answered; ${results.reduce((sum, item) => sum + item.searches, 0)} searches used. Read each answer against its page before enabling an agency.`)
process.exit(0)
