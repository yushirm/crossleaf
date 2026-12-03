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

    def add_other_edition(self, suffix):
        eid = 'edition-' + suffix * 24
        edition = self.data['editions'][EDITION]
        self.data['editions'][eid] = {**edition, 'id': eid, 'rights': dict(edition['rights'])}
        source = self.data['files']['file-html']
        fid = 'file-' + suffix
        self.data['files'][fid] = {**source, 'id': fid, 'edition_id': eid}
        return eid, fid

    def test_acquisition_failed_active_file_is_unavailable_not_retired(self):
        self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        eid, fid = self.add_other_edition('b')
        self.run_compiler()
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        self.data['files'][fid]['status'] = 'failed'
        result = self.run_compiler()
        self.assertEqual([e['edition'] for e in result['unavailable']], [eid])
        self.assertEqual(result['retired'], [])
        self.assertTrue(result['coverage_regressed'])
        self.assertEqual([e['edition'] for e in json.loads(current.read_bytes())['editions']], [EDITION])
        self.assertEqual((self.root / result['previous_report']).read_bytes(), before)
        self.assertTrue(self.run_compiler()['coverage_regressed'])

    def test_rights_retirement_does_not_leave_stale_current_index_after_other_failure(self):
        self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        retired, _ = self.add_other_edition('b')
        failed, fid = self.add_other_edition('c')
        self.run_compiler()
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        self.data['editions'][retired]['rights']['local_access'] = 'withdrawn'
        self.data['files'][fid]['local_path'] = 'originals/sivananda/html/missing.html'
        result = self.run_compiler()
        published = json.loads(current.read_bytes())
        self.assertEqual([e['edition'] for e in published['editions']], [EDITION])
        self.assertEqual([e['edition'] for e in published['retired']], [retired])
        self.assertEqual([e['edition'] for e in published['unavailable']], [failed])
        self.assertEqual((self.root / result['previous_report']).read_bytes(), before)
        self.assertEqual([e['edition'] for e in self.run_compiler()['retired']], [retired])

    def test_damaged_report_is_archived_byte_for_byte_and_rebuilt(self):
        self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        current = self.root / 'reports/sivananda-compile.json'
        for damaged in (b'{', b'\xff', b'[]', b'{"language":"English"}',
                        b'{"language":"English","editions":[null],"skipped":[]}'):
            with self.subTest(damaged=damaged):
                before = self.run_compiler()['editions'][0]['sha256']
                current.write_bytes(damaged)
                rebuilt = self.run_compiler()
                self.assertIsNone(rebuilt['coverage_regressed'])
                self.assertEqual(rebuilt['prior_coverage'], 'unknown')
                self.assertEqual((self.root / rebuilt['damaged_previous_report']).read_bytes(), damaged)
                self.assertEqual(rebuilt['editions'][0]['sha256'], before)
                self.assertEqual(json.loads(current.read_bytes()), rebuilt)

    def test_note_only_epub_falls_back_to_body_text(self):
        self.cover_fixture(('notes.xhtml', '<html><body><aside role="doc-footnote">Note.</aside></body></html>'))
        self.assertEqual(self.run_compiler()['editions'], [])
        self.add_file('html', b'<html><body><p>Body text.</p></body></html>')
        entry = self.run_compiler()['editions'][0]
        self.assertEqual(entry['files'], ['file-html'])
        self.assertIn('body', entry['fallback_errors'][0]['error'])

    def test_unchanged_catalogue_and_intact_packs_keep_last_good_index(self):
        original = self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        self.run_compiler()
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        original.write_bytes(b'damaged')
        result = compile_library(self.root)
        self.assertTrue(result['coverage_regressed'])
        self.assertEqual(result['report_path'], 'reports/sivananda-attempt.json')
        self.assertEqual(current.read_bytes(), before)

    def test_recovered_footnote_preserves_legacy_ids_and_block_locators(self):
        self.add_file('html', b'<html><body><p>Before.</p><aside role="doc-footnote"><p>Note.</p></aside>'
                              b'<p>After.</p></body></html>')
        entry = self.run_compiler()['editions'][0]
        before, note, after = json.loads((self.root / entry['path']).read_bytes())['passages']
        self.assertTrue(note['locator'].startswith('supplemental block '))
        self.assertNotIn(note['source']['block'], {1, 2})
        for number, passage in enumerate((before, after), 1):
            source = passage['source']
            identity = json.dumps([EDITION, source['fileId'], source['sha256'], '', number, passage['text']])
            self.assertEqual(passage['id'], 'passage-' + fixtures.hashlib.sha256(identity.encode()).hexdigest())
            self.assertEqual(passage['locator'], f'block {number}')
            self.assertEqual(source['block'], number)

    def test_independent_epub_member_does_not_inherit_a_heading(self):
        self.cover_fixture(('chapter.xhtml', '<html><body><h1>Chapter</h1><p>Text.</p></body></html>'),
                           ('appendix.xhtml', '<html><body><h2>Appendix</h2><p>Appendix text.</p></body></html>'))
        entry = self.run_compiler()['editions'][0]
        chapter, text, appendix, appendix_text = json.loads((self.root / entry['path']).read_bytes())['passages']
        self.assertEqual(text['structure']['headings'], [chapter['id']])
        self.assertNotIn('headings', appendix['structure'])
        self.assertEqual(appendix_text['structure']['headings'], [appendix['id']])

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
        self.assertEqual([p.get('role') for p in pack['passages']], [None, 'contents', None, None])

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

    def test_invalid_pack_preserves_previous_index_without_advertising_bad_pack(self):
        self.add_file('html', b'<html><body><p>Example.</p></body></html>')
        previous = self.run_compiler()
        path = self.root / previous['editions'][0]['path']
        current = self.root / 'reports/sivananda-compile.json'
        before = current.read_bytes()
        path.write_bytes(b'corrupt')
        report = compile_library(self.root)
        self.assertFalse(report['editions'])
        self.assertEqual(json.loads(current.read_bytes())['editions'], [])
        self.assertEqual((self.root / report['previous_report']).read_bytes(), before)
        self.assertEqual(path.read_bytes(), b'corrupt')
        self.assertNotIn('Example.', json.dumps(report['skipped']))
