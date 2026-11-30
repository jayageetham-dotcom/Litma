import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:litma/data/spell.dart';
import 'package:litma/data/spell_words.dart';

/// The quiet spelling check must give the web's answers (test/spell_words_vectors.json, written by
/// `npm run mobile:assets` from packages/shared/src/spell-words.ts and spell.ts with the small word
/// list test/manglish_rank_words.txt as the common words).
void main() {
  final v = jsonDecode(File('test/spell_words_vectors.json').readAsStringSync()) as Map<String, dynamic>;
  final list = File('test/manglish_rank_words.txt').readAsStringSync().split('\n');
  final common = CommonWords(list, top: v['top'] as int);
  final dict = (v['dict'] as List).cast<String>();
  final engineData = (v['engine'] as Map).cast<String, dynamic>();
  Future<Map<String, EngineVerdict>?> engine(List<String> words) async => {
        for (final w in words)
          if (engineData[w] != null) w: EngineVerdict(engineData[w]['k'] as String, ((engineData[w]['fix'] as List?) ?? const []).cast<String>()),
      };
  Speller speller() => Speller.from((_) async => 'all', (path) async => path == 'words/all' ? dict.join('\n') : null);
  List<Object> issues(List<SpellIssue> l) => [
        for (final i in l) [i.from, i.to, i.text, i.kind.name, i.fix],
      ];

  test('aksharas, small edits and compound splits match the web', () {
    for (final e in (v['akshara'] as Map).cast<String, dynamic>().entries) {
      expect(aksharaCount(e.key), e.value, reason: e.key);
    }
    for (final p in (v['small'] as List).cast<List>()) {
      expect(smallEdit(p[0] as String, p[1] as String), p[2], reason: '${p[0]} ${p[1]}');
    }
    for (final e in (v['splits'] as Map).cast<String, dynamic>().entries) {
      final want = [for (final s in e.value as List) [(s[0] as List).cast<String>(), s[1] as String]];
      expect([for (final (l, r) in compoundSplits(e.key)) [l, r]], want, reason: e.key);
    }
  });

  test('common words, close words and typo fixes match the web', () async {
    for (final e in (v['rank'] as Map).cast<String, dynamic>().entries) {
      expect([common.rank(e.key), common.isCommon(e.key)], e.value, reason: e.key);
    }
    for (final e in (v['near'] as Map).cast<String, dynamic>().entries) {
      expect(common.near(e.key, max: 8), (e.value as List).cast<String>(), reason: e.key);
    }
    for (final e in (v['typo'] as Map).cast<String, dynamic>().entries) {
      final fix = ((engineData[e.key]?['fix'] as List?) ?? const []).cast<String>();
      expect(typoFixes(e.key, fix, common), (e.value as List).cast<String>(), reason: e.key);
    }
    Future<bool> known(String w) async => common.isCommon(w) || dict.contains(w);
    for (final e in (v['compound'] as Map).cast<String, dynamic>().entries) {
      expect(await isCompound(e.key, known), e.value, reason: e.key);
    }
  });

  test("learned words and the writer's own words match the web", () {
    final learn = (v['learn'] as Map).cast<String, dynamic>();
    expect(learnWords((learn['texts'] as List).cast<String>()).toList()..sort(), (learn['words'] as List).cast<String>());
    final merge = (v['merge'] as Map).cast<String, dynamic>();
    expect(mergeMyWords([for (final l in merge['lists'] as List) (l as List).cast<String>()]), (merge['out'] as List).cast<String>());
  });

  test('the whole check marks what the web marks', () async {
    final mine = (v['mine'] as List).cast<String>().toSet();
    for (final c in (v['check'] as List).cast<Map>()) {
      final text = c['text'] as String;
      expect(issues(await speller().check(text, common: common)), c['plain'], reason: 'plain: $text');
      expect(issues(await speller().check(text, common: common, engine: engine, mine: mine)), c['engine'], reason: 'engine: $text');
      expect(issues(await speller().check(text, common: common, engine: engine, unknown: true)), c['unknown'], reason: 'unknown: $text');
      expect(issues(await speller().check(text)), c['noCommon'], reason: 'no common words: $text');
    }
  });

  test('correct words and compounds stay unmarked; a slip of a common word gets the right fix first', () async {
    final s = speller();
    expect(await s.check('മഴക്കാലം പുഴക്കര വീട്ടുമുറ്റം കുട്ടിക്കഥ ജലജീവി മരക്കൊമ്പ്', common: common), isEmpty);
    final found = await s.check('അവൻ പറഞു, ശേശം', common: common);
    expect([for (final i in found) (i.text, i.kind, i.fix.first)], [('പറഞു', SpellKind.suspect, 'പറഞ്ഞു'), ('ശേശം', SpellKind.suspect, 'ശേഷം')]);
    // without the common words nothing is asked about as a typo
    expect(await s.check('അവൻ പറഞു, ശേശം'), isEmpty);
    // the writer's own words are never marked
    expect(await s.check('ഹന്ന വന്നു', common: common, mine: {'ഹന്ന'}), isEmpty);
  });
}
