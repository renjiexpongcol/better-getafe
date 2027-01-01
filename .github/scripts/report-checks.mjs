// Turns the results of the daily check into issues: one open issue for each failing
// check, kept up to date, and closed when the check passes again.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const marker = name => `<!-- automatic-check:${name} -->`

// The lines that say what failed, or the end of the output when there are none.
export function summarize(log) {
  const lines = log.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean)
  const failures = [...new Set(lines.filter(line => !/^\s*✔/.test(line) && /^\s*(✖|not ok)\s(?!failing tests)|\serror\s|^\s*(\w*Error|error)\b.*:/.test(line)).map(line => line.trim().replace(/ \([\d.]+ms\)$/, '')))]
  // A code fence in the output must not end the one around it.
  return (failures.length ? failures.slice(0, 30) : lines.slice(-30)).join('\n').replaceAll('```', "'''").slice(0, 6000)
}

async function readResults(folder) {
  const results = []
  for (const entry of await readdir(folder)) {
    const [name, title, outcome] = (await readFile(path.join(folder, entry, 'result.txt'), 'utf8')).trim().split('\n')
    results.push({ name, title, outcome, log: await readFile(path.join(folder, entry, 'output.log'), 'utf8').catch(() => '') })
  }
  return results
}

export async function report({ github, context, folder }) {
  const { owner, repo } = context.repo
  const run = `${context.serverUrl}/${owner}/${repo}/actions/runs/${context.runId}`
  const open = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: 'open', labels: 'automated', per_page: 100 })
  for (const { name, title, outcome, log } of await readResults(folder)) {
    const existing = open.find(issue => !issue.pull_request && issue.body?.includes(marker(name)))
    if (outcome === 'failure') {
      const body = `${marker(name)}\nThe automatic check **${title}** fails on the main branch.\n\n\`\`\`text\n${summarize(log)}\n\`\`\`\n\n[Full output](${run})\n\nThis issue is updated by each check and closes by itself when the check passes.`
      if (existing) await github.rest.issues.update({ owner, repo, issue_number: existing.number, body })
      else await github.rest.issues.create({ owner, repo, title: `Automatic check fails: ${title}`, body, labels: ['bug', 'automated'], assignees: [owner] })
    } else if (outcome === 'success' && existing) {
      await github.rest.issues.createComment({ owner, repo, issue_number: existing.number, body: `This check passes again. [Full output](${run})` })
      await github.rest.issues.update({ owner, repo, issue_number: existing.number, state: 'closed', state_reason: 'completed' })
    }
  }
}
