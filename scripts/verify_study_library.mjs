// Local-only smoke test using the same loader and search as Study Desk.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { loadCompiledLibrary, searchCorpus, validateCorpus } from '../prototype/core.mjs';

const [directory, mode = 'current'] = process.argv.slice(2);
if (!directory || !['current', 'sample'].includes(mode)) {
  console.error('Usage: node scripts/verify_study_library.mjs PRIVATE_ROOT [current|sample]');
  process.exit(2);
}

async function verify(root) {
  const start = performance.now();
  const current = 'reports/sivananda-compile.json';
  const reportPath = mode === 'sample' ? 'reports/sivananda-sample.json' : current;
  const report = JSON.parse(await readFile(resolve(root, reportPath), 'utf8'));
  const files = [];
  for (const [physical, virtual] of [[reportPath, current], ['catalogue/sivananda.json', 'catalogue/sivananda.json'],
    ...report.editions.map(entry => {
      assert.match(entry.edition, /^edition-[0-9a-f]{24}$/);
      assert.match(entry.sha256, /^[0-9a-f]{64}$/);
      const expected = `compiled/sivananda/${entry.edition}-${entry.sha256}.json`;
      assert.equal(entry.path, expected);
      return [expected, expected];
    })]) {
    const filename = resolve(root, physical);
    files.push({ webkitRelativePath: `library/${virtual}`, size: (await stat(filename)).size,
      arrayBuffer: async () => new Uint8Array(await readFile(filename)).buffer });
  }
  const corpus = await loadCompiledLibrary(files);
  assert.throws(() => validateCorpus({ version: 1, works: [...corpus.works.values()],
    passages: [...corpus.passages.values()], concepts: [], relationships: [] }, { publicOnly: true }),
  /Public bundle contains uncleared work/);
  const earlier = new Set();
  let structural = 0;
  for (const p of corpus.passages.values()) {
    structural += Number(Boolean(p.role));
    let level = 0;
    for (const id of p.structure?.headings ?? []) {
      const heading = corpus.passages.get(id);
      assert.ok(earlier.has(id) && heading.workId === p.workId && heading.source.fileId === p.source.fileId);
      assert.ok(heading.structure.headingLevel > level && !heading.role);
      level = heading.structure.headingLevel;
    }
    if (p.structure?.lines) assert.equal(p.structure.lines.filter(Boolean).join(' '), p.text);
    earlier.add(p.id);
  }
  const all = searchCorpus(corpus, '', { includeStructural: true }).passages;
  assert.equal(all.length, corpus.passages.size);
  assert.equal(searchCorpus(corpus, '').passages.length, all.length - structural);
  const searchable = all.filter(p => !p.role);
  if (searchable.length) {
    const known = searchable[0];
    const term = known.text.split(/\s+/, 1)[0];
    assert.ok(searchCorpus(corpus, term, { workId: known.workId }).passages.some(p => p.id === known.id));
  }
  console.log(JSON.stringify({ editions: corpus.works.size, passages: corpus.passages.size,
    excludedFromDefaultSearch: structural, packBytes: files.slice(2).reduce((sum, file) => sum + file.size, 0),
    importAndSearchMs: Math.round(performance.now() - start), peakRssKiB: process.resourceUsage().maxRSS }));
}

try {
  await verify(resolve(directory));
} catch (error) {
  // Assertion diagnostics may contain publisher text. Never print them.
  console.error(`Local library verification failed (${error.name}); inspect the private files locally.`);
  process.exitCode = 1;
}
