import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

function pages(endpoint) {
  const output = execFileSync('gh', ['api', '--paginate', '--slurp', endpoint], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  return JSON.parse(output).flat();
}

export function overlap(left, right) {
  const names = files => files.flatMap(f => [f.filename, f.previous_filename].filter(Boolean));
  const ours = new Set(names(left));
  return [...new Set(names(right).filter(name => ours.has(name)))].sort();
}

export function report() {
  const { PR_NUMBER, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY } = process.env;
  const base = 'repos/' + GITHUB_REPOSITORY + '/pulls';
  const files = number => pages(base + '/' + number + '/files?per_page=100');
  const others = pages(base + '?state=open&base=main&per_page=100').filter(pr => pr.number !== Number(PR_NUMBER));
  const ours = files(PR_NUMBER);
  const lines = ['## Files shared with other open PRs targeting main', ''];
  for (const pr of others) {
    const common = overlap(ours, files(pr.number));
    if (!common.length) continue;
    console.log('::warning::Review ' + common.length + ' overlapping path(s) with PR #' + pr.number);
    lines.push('### PR #' + pr.number);
    for (const name of common) lines.push('    ' + name.replace(/[\r\n\x00-\x1f]/g, ' '));
    lines.push('');
  }
  if (lines.length === 2) lines.push('No shared paths found at check time.');
  lines.push('', 'Advisory only. Recheck before merging. GitHub lists up to 3,000 files per PR.');
  appendFileSync(GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}
