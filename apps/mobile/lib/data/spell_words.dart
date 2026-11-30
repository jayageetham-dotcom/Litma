/// What the spelling check knows about words beyond the dictionary: a port of
/// packages/shared/src/spell-words.ts (keep the two in step; same answers checked by
/// test/spell_words_test.dart against test/spell_words_vectors.json, written by
/// `npm run mobile:assets`).
///
/// - Common words (the most used forms of /dict/manglish-words.txt): a common word is fine, and an
///   unknown word is only asked about when it sits one small edit from a common word.
/// - [smallEdit]: one letter or sign changed, added, left out or swapped with its neighbour, or a
///   doubled letter or conjunct half (്ക) added or left out.
/// - Compounds ([isCompound]): two or three known parts with the usual sandhi joins.
/// - Learned words ([learnWords]): words the writer uses in their other works.
library;

/// How many of the most used forms count as common.
const commonTop = 30000;

/// A word in at least this many of the writer's other works counts as theirs…
const learnWorks = 2;

/// …or used at least this many times across them.
const learnTimes = 3;

/// The writer's own words kept with the account (preferences.myWords).
const myWordsMax = 2000;

/// A listed (not common) word is only asked about when its fix is this many times higher in the list.
const listedRatio = 60;

const _virama = '്';
final _consonant = RegExp('[ക-ഺ]');
final _starts = RegExp('[അ-ഔക-ഺൔ-ൖൟ-ൡൺ-ൿ]');
const _signOf = {
  'ാ': 'ആ', 'ി': 'ഇ', 'ീ': 'ഈ', 'ു': 'ഉ', 'ൂ': 'ഊ', 'ൃ': 'ഋ', 'െ': 'എ',
  'േ': 'ഏ', 'ൈ': 'ഐ', 'ൊ': 'ഒ', 'ോ': 'ഓ', 'ൗ': 'ഔ', 'ൌ': 'ഔ',
};
const _chillu = {'ന': 'ൻ', 'ണ': 'ൺ', 'ര': 'ർ', 'ല': 'ൽ', 'ള': 'ൾ'};
const _doubling = {'ക', 'ച', 'ട', 'ത', 'പ'};
final _notBetween = RegExp('[ാ-്ൗംഃ‌‍]');
final _onlyMl = RegExp(r'^[ഀ-ൿ]+$');
final _mlRun = RegExp('[ഀ-ൿ‌‍]+');

List<String> _chars(String w) => [for (final r in w.runes) String.fromCharCode(r)];
bool _isConsonant(String c) => _consonant.hasMatch(c);

/// Joiners never change a word's spelling here.
String plainWord(String w) => w.replaceAll(RegExp('[‌‍]'), '');

/// Aksharas in a word (consonant clusters count once).
int aksharaCount(String word) {
  final ch = _chars(word);
  var n = 0;
  for (var i = 0; i < ch.length; i++) {
    if (_starts.hasMatch(ch[i]) && !(_isConsonant(ch[i]) && i > 0 && ch[i - 1] == _virama)) n++;
  }
  return n;
}

bool _pairAt(List<String> d, int i) => (d[i] == _virama && _isConsonant(d[i + 1])) || (_isConsonant(d[i]) && d[i + 1] == _virama);

/// One small edit apart: one code point changed, added or left out, two neighbours swapped, or a
/// "്X" pair added or left out.
bool smallEdit(String a, String b) {
  if (a == b) return false;
  final x = _chars(a);
  final y = _chars(b);
  if ((x.length - y.length).abs() > 2) return false;
  var i = 0;
  while (i < x.length && i < y.length && x[i] == y[i]) {
    i++;
  }
  var j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] == y[y.length - 1 - j]) {
    j++;
  }
  final dx = x.sublist(i, x.length - j);
  final dy = y.sublist(i, y.length - j);
  bool pair(List<String> d) => d.length == 2 && _pairAt(d, 0);
  if (dx.length + dy.length == 1) return true;
  if (dx.length == 1 && dy.length == 1) return true;
  if (dx.length == 2 && dy.length == 2 && dx[0] == dy[1] && dx[1] == dy[0]) return true;
  if ((dx.isEmpty && pair(dy)) || (dy.isEmpty && pair(dx))) return true;
  return false;
}

/// The forms a word takes with one code point, or one "്X" / "X്" pair, left out.
List<String> _deletions(String w) {
  final ch = _chars(w);
  final out = <String>{};
  for (var i = 0; i < ch.length; i++) {
    out.add([...ch.sublist(0, i), ...ch.sublist(i + 1)].join());
    if (i + 1 < ch.length && _pairAt(ch, i)) out.add([...ch.sublist(0, i), ...ch.sublist(i + 2)].join());
  }
  out.remove(w);
  return out.toList();
}

/// Common words from a word list (most used first), as shared `createCommonWords`. The neighbour
/// index is built the first time [near] is asked.
class CommonWords {
  CommonWords(Iterable<String> list, {this.top = commonTop}) {
    for (final raw in list) {
      final w = plainWord(raw.trim());
      if (w.isEmpty || !_onlyMl.hasMatch(w) || _ranks.containsKey(w)) continue;
      _ranks[w] = _ranks.length;
      if (_words.length < top) _words.add(w);
    }
  }

  final int top;
  final _ranks = <String, int>{};
  final _words = <String>[];
  Map<String, List<int>>? _index;

  /// Place in the whole list (0 = most used), or -1 when the word isn't listed.
  int rank(String word) => _ranks[plainWord(word)] ?? -1;

  /// Among the [top] most used words.
  bool isCommon(String word) => (_ranks[plainWord(word)] ?? top) < top;

  Map<String, List<int>> _build() {
    final idx = <String, List<int>>{};
    for (var n = 0; n < _words.length; n++) {
      final w = _words[n];
      if (w.runes.length < 3) continue;
      for (final d in _deletions(w)) {
        (idx[d] ??= <int>[]).add(n);
      }
    }
    return idx;
  }

  /// Common words one small edit from [word], most used first.
  List<String> near(String word, {int max = 4}) {
    final w = plainWord(word);
    if (w.runes.length < 3) return const [];
    final index = _index ??= _build();
    final found = <int>{...?index[w]};
    for (final d in _deletions(w)) {
      final r = _ranks[d];
      if (r != null && r < top) found.add(r);
      found.addAll(index[d] ?? const <int>[]);
    }
    final sorted = found.toList()..sort();
    return sorted.map((n) => _words[n]).where((c) => c != w && smallEdit(w, c)).take(max).toList();
  }
}

/// Words the writer uses in at least [learnWorks] of [texts], or [learnTimes] times across them.
/// Short words (one akshara) are left out.
Set<String> learnWords(Iterable<String> texts) {
  final works = <String, int>{};
  final times = <String, int>{};
  for (final t in texts) {
    final seen = <String>{};
    for (final m in _mlRun.allMatches(t)) {
      final w = plainWord(m.group(0)!);
      if (aksharaCount(w) < 2) continue;
      times[w] = (times[w] ?? 0) + 1;
      if (seen.add(w)) works[w] = (works[w] ?? 0) + 1;
    }
  }
  return {
    for (final e in times.entries)
      if (e.value >= learnTimes || (works[e.key] ?? 0) >= learnWorks) e.key,
  };
}

/// The writer's own words merged and capped (newest kept), for preferences.myWords.
List<String> mergeMyWords(List<Iterable<Object?>?> lists) {
  final out = <String>[];
  final seen = <String>{};
  for (final l in lists) {
    for (final raw in l ?? const <Object?>[]) {
      final w = raw is String ? plainWord(raw.trim()) : '';
      if (w.isEmpty || !seen.add(w)) continue;
      out.add(w);
    }
  }
  return out.length > myWordsMax ? out.sublist(out.length - myWordsMax) : out;
}

/// The ways a word may split into a left part and the rest, with the parts as written alone.
List<(List<String>, String)> compoundSplits(String word) {
  final ch = _chars(word);
  final out = <(List<String>, String)>[];
  for (var i = 2; i < ch.length - 1; i++) {
    final l = ch.sublist(0, i).join();
    final r = ch.sublist(i).join();
    final r0 = ch[i];
    final prev = ch[i - 1];
    final sign = _signOf[r0];
    if (sign != null) {
      final right = sign + ch.sublist(i + 1).join();
      if (aksharaCount(right) < 3) continue;
      final lefts = ['$l$_virama'];
      if (prev == 'മ') lefts.add('${ch.sublist(0, i - 1).join()}ം');
      final chillu = _chillu[prev];
      if (chillu != null) lefts.add(ch.sublist(0, i - 1).join() + chillu);
      if ((prev == 'യ' || prev == 'വ') && i > 2) lefts.add(ch.sublist(0, i - 1).join());
      out.add((lefts, right));
      continue;
    }
    if (_notBetween.hasMatch(r0) || prev == _virama) continue;
    out.add(([l, '$lം'], r));
    if (_doubling.contains(r0) && i + 2 < ch.length && ch[i + 1] == _virama && ch[i + 2] == r0) out.add(([l, '$lം'], ch.sublist(i + 2).join()));
  }
  return out;
}

typedef KnownPart = Future<bool> Function(String w);

/// Whether a word is two or three known parts joined (each part at least two aksharas and three
/// letters). [known] answers for a part written alone; the last part may also carry endings ([knownLast]).
Future<bool> isCompound(String word, KnownPart known, {KnownPart? knownLast, int depth = 2}) async {
  final last = knownLast ?? known;
  bool big(String p) => aksharaCount(p) >= 2 && p.runes.length >= 3;
  for (final (lefts, right) in compoundSplits(word)) {
    if (!big(right)) continue;
    var left = false;
    for (final l in lefts) {
      if (big(l) && await known(l)) {
        left = true;
        break;
      }
    }
    if (!left) continue;
    if (await last(right)) return true;
    if (depth > 1 && aksharaCount(right) >= 4 && await isCompound(right, known, knownLast: last, depth: depth - 1)) return true;
  }
  return false;
}
