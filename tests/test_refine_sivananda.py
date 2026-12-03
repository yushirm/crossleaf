import json
import unittest

import test_compile_sivananda as fixtures
from test_compile_sivananda import EDITION
from compile_sivananda import compile_library


class RefinementTests(unittest.TestCase):
    setUp = fixtures.CompilerTests.setUp
    add_file = fixtures.CompilerTests.add_file
    run_compiler = fixtures.CompilerTests.run_compiler
    cover_fixture = fixtures.CompilerTests.cover_fixture

    def test_inline_semantics_do_not_split_words(self):
        self.add_file('html', b'<html><body><p>pr<span role="doc-verse">ac</span>tice</p></body></html>')
        report = self.run_compiler()
        pack = json.loads((self.root / report['editions'][0]['path']).read_bytes())
        self.assertEqual([p['text'] for p in pack['passages']], ['practice'])

    def test_explicit_toc_does_not_label_the_following_fragment_link(self):
        self.add_file('html', b'<html><body><h1>Contents</h1><nav role="doc-toc"><p><a href="#a">A</a></p></nav>'
                              b'<p><a href="#b">Standalone source link</a></p><p id="b">Study text.</p></body></html>')
        report = self.run_compiler()
        pack = json.loads((self.root / report['editions'][0]['path']).read_bytes())
        self.assertEqual([p.get('role') for p in pack['passages']], ['contents', 'contents', None, None])

    def test_toc_only_preferred_representation_does_not_block_fallback(self):
        self.cover_fixture(('toc.xhtml', '<html><body><nav role="doc-toc"><p>Outline</p></nav></body></html>'))
        self.add_file('html', b'<html><body><p>Study text.</p></body></html>')
        self.assertEqual(self.run_compiler()['editions'][0]['files'], ['file-html'])

    def test_retries_preferred_representation_after_temporary_failure(self):
        preferred = self.cover_fixture(('book.xhtml', '<html><body><p>Study text.</p></body></html>'))
        original = preferred.read_bytes()
        preferred.write_bytes(b'incomplete')
        self.add_file('html', b'<html><body><p>Fallback text.</p></body></html>')
        self.assertEqual(self.run_compiler()['editions'][0]['files'], ['file-html'])
        preferred.write_bytes(original)
        self.assertEqual(self.run_compiler()['editions'][0]['files'], ['file-epub'])

    def test_damaged_checkpoint_entry_is_rebuilt(self):
        self.add_file('html', b'<html><body><p>Study text.</p></body></html>')
        self.run_compiler()
        checkpoint = self.root / f'compiled/sivananda-checkpoints/{EDITION}.json'
        cache = json.loads(checkpoint.read_bytes())
        del cache['entry']['passages']
        fixtures.write_json(checkpoint, cache)
        self.assertEqual(self.run_compiler()['editions'][0]['passages'], 1)

    def test_semantic_markup_preserves_hierarchy_verse_and_short_text(self):
        self.add_file('html', '''<html><head><meta charset="utf-8"></head><body><main>
          <nav role="doc-toc"><a href="#study">Outline</a></nav>
          <h1 id="study">Study</h1><h2>Practice</h2>
          <p role="doc-verse">ॐ<br>śāntiḥ</p><p>ॐ</p><p role="doc-footnote">A note.</p>
          <h1>Next</h1><p role="doc-foreword">An introduction.</p>
          </main></body></html>'''.encode())
        report = self.run_compiler()
        pack = json.loads((self.root / report['editions'][0]['path']).read_bytes())
        self.assertEqual([p['text'] for p in pack['passages']],
                         ['Outline', 'Study', 'Practice', 'ॐ śāntiḥ', 'ॐ', 'A note.', 'Next', 'An introduction.'])
        toc, chapter, section, verse, term, note, next_chapter, introduction = pack['passages']
        self.assertEqual(toc['role'], 'contents')
        self.assertEqual(section['structure']['headings'], [chapter['id']])
        self.assertEqual(verse['structure']['headings'], [chapter['id'], section['id']])
        self.assertEqual(verse['structure']['lines'], ['ॐ', 'śāntiḥ'])
        self.assertEqual(verse['structure']['kind'], 'verse')
        self.assertNotIn('role', term)
        self.assertEqual(note['structure']['kind'], 'footnote')
        self.assertEqual(introduction['structure']['kind'], 'editorial')
        self.assertEqual(introduction['structure']['headings'], [next_chapter['id']])
        self.assertNotIn('author', verse)

    def test_sample_leaves_library_report_untouched_and_reuses_verified_checkpoint(self):
        original = self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        report = self.run_compiler()
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        sample = compile_library(self.root, sample_ids={EDITION})
        self.assertEqual(sample['quality']['cache_hits'], 1)
        self.assertEqual(sample['editions'][0]['sha256'], report['editions'][0]['sha256'])
        self.assertEqual(current.read_bytes(), before)
        self.assertTrue((self.root / 'reports/sivananda-sample.json').is_file())
        original.write_bytes(b'changed')
        sample = compile_library(self.root, sample_ids={EDITION})
        self.assertEqual(sample['editions'], [])
        self.assertEqual(current.read_bytes(), before)
        self.assertTrue((self.root / report['editions'][0]['path']).is_file())

    def test_quality_counts_exact_repeats_without_removing_them(self):
        self.add_file('html', b'<html><body><p>Example.</p><p>Example.</p><p>example.</p></body></html>')
        report = self.run_compiler()
        self.assertEqual(report['quality']['exact_repeat_groups'], 1)
        self.assertEqual(report['quality']['exact_repeat_passages'], 2)
        self.assertEqual(report['editions'][0]['passages'], 3)
        groups = json.loads((self.root / report['quality']['repeat_index']).read_bytes())
        self.assertEqual(len(next(iter(groups.values()))), 2)

    def test_invalid_pack_does_not_retire_previous_library(self):
        self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        previous = self.run_compiler()
        path = self.root / previous['editions'][0]['path']
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        path.write_bytes(b'corrupt')
        report = compile_library(self.root)
        self.assertFalse(report['editions'])
        self.assertEqual(current.read_bytes(), before)
        self.assertNotIn('Example.', json.dumps(report['skipped']))
