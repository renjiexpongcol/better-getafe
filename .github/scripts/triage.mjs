// Labels and assigns new issues and pull requests. It reads only the title, the
// text and the names of changed files, and never runs code from a pull request.
const WORDS = [
  ['accessibility', /accessib|screen reader|keyboard|contrast/i],
  ['area: newsletter', /newsletter|unsubscribe/i],
  ['area: school', /\bschools?\b|learner|enrol|attendance/i],
  ['area: e-services', /e-?services?\b|appointment|application|payment|permit|document/i],
  ['area: database', /database|migration|typeorm|\bsql\b/i],
  ['area: tests', /\btests?\b|\blint\b/i],
  ['area: website', /homepage|\bpages?\b|layout|button|phone|screen|footer|header|menu/i],
]
const FILES = [
  ['documentation', /^docs\/|\.md$/],
  ['area: tests', /^scripts\/test-/],
  ['area: automation', /^\.github\//],
  ['area: database', /^database\/|^server\/src\/(database|entities)\//],
  ['area: newsletter', /newsletter/i],
  ['area: school', /school/i],
  ['area: e-services', /eservice|appointment|citizen/i],
  ['area: website', /^(src|public|apps)\//],
  ['area: server', /^(server|services)\//],
]
const matching = (rules, values) => rules.filter(([, rule]) => values.some(value => rule.test(value))).map(([label]) => label)

export const issueLabels = ({ title = '', body = '' }) => matching(WORDS, [title, body || ''])
export const fileLabels = files => matching(FILES, files)

export async function triage({ github, context }) {
  const { owner, repo } = context.repo
  const pull = context.payload.pull_request
  const item = pull || context.payload.issue
  const target = { owner, repo, issue_number: item.number }
  let labels
  if (pull) {
    const files = await github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number: pull.number, per_page: 100 })
    labels = fileLabels(files.map(file => file.filename))
  } else labels = issueLabels(item)
  if (labels.length) await github.rest.issues.addLabels({ ...target, labels })
  if (!item.assignees?.length) await github.rest.issues.addAssignees({ ...target, assignees: [owner] })
}
