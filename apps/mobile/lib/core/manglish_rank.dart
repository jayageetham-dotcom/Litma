/// Ranked offline Manglish suggestions: a port of packages/shared/src/manglish-rank.ts (keep the two
/// in step; test/manglish_rank_test.dart checks this port against the web engine's answers).
///
/// The letter rules in manglish.dart spell "enthaanu" as എന്താനു. With a word list (most used first,
/// the website's /dict/manglish-words.txt), this finds the real words that sound like what was
/// typed: a loose sound skeleton (ന/ണ, ല/ള, ര/റ, ത/ട/ദ, vowel length, doubled letters, a final
/// u or ് fall together) indexed by its consonant outline, then scored by closeness, the plain
/// reading, the vowel lengths the writer typed and how common the word is.
///
/// Nothing is forced on writers: with no close real word the plain reading leads, and it always
/// stays in the first six. Capitals, ~ and _, Litma's fixed words, word pieces and anything with
/// digits or punctuation keep the letter readings.
library;

import 'dart:math' as math;

import 'manglish.dart';

const String _virama = '്';
const Map<String, String> _sign = {
  'ാ': 'a', 'ി': 'i', 'ീ': 'i', 'ു': 'u', 'ൂ': 'u', 'ൃ': 'ri', 'െ': 'e', 'േ': 'e',
  'ൈ': 'ai', 'ൊ': 'o', 'ോ': 'o', 'ൌ': 'au', 'ൗ': 'au',
};
const Map<String, String> _ind = {
  'അ': 'a', 'ആ': 'a', 'ഇ': 'i', 'ഈ': 'i', 'ഉ': 'u', 'ഊ': 'u', 'ഋ': 'ri', 'എ': 'e', 'ഏ': 'e',
  'ഐ': 'ai', 'ഒ': 'o', 'ഓ': 'o', 'ഔ': 'au',
};
const Map<String, String> _cons = {
  'ക': 'k', 'ഖ': 'k', 'ഗ': 'g', 'ഘ': 'g', 'ങ': 'n',
  'ച': 'c', 'ഛ': 'c', 'ജ': 'j', 'ഝ': 'j', 'ഞ': 'J',
  'ട': 't', 'ഠ': 't', 'ഡ': 't', 'ഢ': 't', 'ണ': 'n',
  'ത': 't', 'ഥ': 't', 'ദ': 't', 'ധ': 't', 'ന': 'n',
  'പ': 'p', 'ഫ': 'p', 'ബ': 'b', 'ഭ': 'b', 'മ': 'm',
  'യ': 'y', 'ര': 'r', 'റ': 'r', 'ല': 'l', 'ള': 'l', 'വ': 'v',
  'ശ': 's', 'ഷ': 's', 'സ': 's', 'ഹ': 'h', 'ഴ': 'z',
};
const Map<String, String> _chillu = {
  'ൻ': 'n', 'ൺ': 'n', 'ൽ': 'l', 'ൾ': 'l', 'ർ': 'r', 'ൿ': 'k', 'ൔ': 'm', 'ൕ': 'y', 'ൖ': 'z', 'ം': 'm', 'ഃ': 'h',
};

final RegExp _doubled = RegExp(r'(.)\1+');
final RegExp _nasal = RegExp(r'[nm](?=[^aeiouyJ])');
final RegExp _glide = RegExp(r'(?<=[ie])y(?=[aeiou])');
final RegExp _finalU = RegExp(r'(?<=[^aeiou])u$');

String _squeeze(String s) => s
    .replaceAllMapped(_doubled, (m) => m[1]!)
    .replaceAll(_nasal, 'n')
    .replaceAll(_glide, '')
    .replaceAll(_finalU, '');

/// Sound skeleton of a word in Malayalam script.
String scriptKey(String word) {
  final ch = word.replaceAll(RegExp('[‌‍]'), '').split('');
  final out = StringBuffer();
  String? at(int i) => i >= 0 && i < ch.length ? ch[i] : null;
  for (var i = 0; i < ch.length; i++) {
    final c = ch[i];
    final cons = _cons[c];
    if (cons != null) {
      var k = cons;
      final prev = at(i - 1), prev2 = at(i - 2);
      // ന്റ and റ്റ are typed nt and tt
      if (c == 'റ' && prev == _virama && (prev2 == 'ന' || prev2 == 'റ')) k = 't';
      if (c == 'റ' && at(i + 1) == _virama && at(i + 2) == 'റ') k = 't';
      // ങ്ങ is typed ng
      if (c == 'ങ' && at(i + 1) == _virama && at(i + 2) == 'ങ') {
        out.write('ng');
        i += 2;
        continue;
      }
      // ജ്ഞ is typed jn, ഞ്ച nch
      if (c == 'ഞ' && prev == _virama && prev2 == 'ജ') k = 'n';
      if (c == 'ഞ' && at(i + 1) == _virama && at(i + 2) == 'ച') k = 'n';
      out.write(k);
      final nx = at(i + 1);
      if (nx == _virama) {
        i++;
        continue;
      }
      if (nx != null && _sign.containsKey(nx)) {
        out.write(_sign[nx]);
        i++;
        continue;
      }
      out.write('a');
      continue;
    }
    final v = _ind[c] ?? _chillu[c] ?? _sign[c];
    if (v != null) out.write(v);
  }
  return _squeeze(out.toString());
}

/// Consonant outline of a skeleton: the index key.
String outline(String skel) => skel.replaceAll(RegExp('[aeiouy]'), '').replaceAll('g', 'k').replaceAll('b', 'p').replaceAll('z', 'r');

const List<(String, List<String>)> _lat = [
  ('chh', ['c']), ('ksh', ['ks']), ('nch', ['nc']), ('nth', ['nt']),
  ('ng', ['ng', 'n']), ('nk', ['nk']), ('nj', ['J', 'nc', 'Jj']), ('ny', ['J', 'ny']), ('cch', ['c']),
  ('th', ['t']), ('dh', ['t']), ('kh', ['k']), ('gh', ['g']), ('ch', ['c']), ('jh', ['j']),
  ('sh', ['s']), ('zh', ['z']), ('ph', ['p']), ('bh', ['b']),
  ('aa', ['a']), ('ee', ['i', 'e']), ('ii', ['i']), ('oo', ['u', 'o']), ('uu', ['u']),
  ('ae', ['e']), ('ai', ['ai']), ('ei', ['ai']), ('ou', ['au']), ('au', ['au', 'o']), ('oa', ['o']),
  ('x', ['ks']), ('q', ['k']), ('f', ['p']), ('w', ['v']), ('z', ['s', 'z']), ('d', ['t']),
  ('a', ['a']), ('e', ['e']), ('i', ['i']), ('o', ['o']), ('u', ['u']),
  ('k', ['k']), ('g', ['g']), ('c', ['c', 'k']), ('j', ['j']), ('t', ['t']), ('n', ['n']),
  ('p', ['p']), ('b', ['b']), ('m', ['m']), ('y', ['y']), ('Y', ['y', 'i']), ('r', ['r']), ('l', ['l']),
  ('v', ['v']), ('s', ['s']), ('h', ['h']),
];

/// The skeletons a Manglish word may stand for.
List<String> latinKeys(String word, {int limit = 16}) {
  final w = word
      .toLowerCase()
      .replaceAll(RegExp('[^a-z]'), '')
      .replaceAll(RegExp(r'c[ck](?!h)'), 'k')
      .replaceAll(RegExp(r'c(?=[eiy])'), 's')
      .replaceAll('tion', 'shan')
      .replaceAll(RegExp(r'(?<=[^aeiou][^aeiou]?)e$'), '')
      // y before a consonant or at the end: the consonant യ് (പെയ്തു, നായ്) or the vowel of ai (മൈ)
      .replaceAll(RegExp(r'y(?![aeiou])'), 'Y');
  var acc = <String>[''];
  var i = 0;
  while (i < w.length) {
    (String, List<String>)? hit;
    for (final e in _lat) {
      if (w.startsWith(e.$1, i)) {
        hit = e;
        break;
      }
    }
    if (hit == null) {
      i++;
      continue;
    }
    if (hit.$1 == 'h' && i > 0 && !'aeiou'.contains(w[i - 1])) {
      i++;
      continue;
    }
    final next = <String>[];
    for (final a in acc) {
      for (final v in hit.$2) {
        next.add(a + v);
      }
    }
    acc = next.take(limit).toList();
    i += hit.$1.length;
  }
  return acc.map(_squeeze).toSet().toList();
}

const Set<String> _long = {'ാ', 'ീ', 'ൂ', 'േ', 'ോ', 'ആ', 'ഈ', 'ഊ', 'ഏ', 'ഓ', 'ൈ', 'ൗ', 'ൌ', 'ഐ', 'ഔ'};
const Set<String> _short = {'ി', 'ു', 'െ', 'ൊ', 'ൃ', 'അ', 'ഇ', 'ഉ', 'എ', 'ഒ', 'ഋ'};
final RegExp _finalS = RegExp(r'S$');

/// Vowel lengths written in a word (S short, L long), a final short one left out.
String scriptLengths(String word) {
  final ch = word.split('');
  final out = StringBuffer();
  for (var i = 0; i < ch.length; i++) {
    final c = ch[i];
    if (_long.contains(c)) {
      out.write('L');
    } else if (_short.contains(c)) {
      out.write('S');
    } else if (_cons.containsKey(c)) {
      final nx = i + 1 < ch.length ? ch[i + 1] : null;
      if (nx == null || (!_long.contains(nx) && !_short.contains(nx) && nx != _virama)) out.write('S');
    }
  }
  return out.toString().replaceAll(_finalS, '');
}

final RegExp _diphthong = RegExp(r'^(ai|au|ou|ei|ia|io|iu|ua|ue|ui|eo|ea|oe)$');

/// Vowel lengths the writer typed (aa, ee, oo… are long).
String latinLengths(String word) {
  final groups = RegExp('[aeiou]+').allMatches(word.toLowerCase()).map((m) => m[0]!);
  final out = groups.map((g) => g.length > 1 && !_diphthong.hasMatch(g) ? 'L' : 'S').join();
  return out.replaceAll(_finalS, '');
}

const Set<String> _vow = {'a', 'e', 'i', 'o', 'u'};
const Set<String> _near = {'kg', 'gk', 'pb', 'bp', 'cj', 'jc', 'nJ', 'Jn'};
double _cost(String c) => _vow.contains(c) ? 0.5 : 1;

double _skelDist(String a, String b) {
  final n = b.length;
  var prev = List<double>.filled(n + 1, 0);
  for (var j = 1; j <= n; j++) {
    prev[j] = prev[j - 1] + _cost(b[j - 1]);
  }
  for (var i = 1; i <= a.length; i++) {
    final cur = List<double>.filled(n + 1, 0);
    cur[0] = prev[0] + _cost(a[i - 1]);
    for (var j = 1; j <= n; j++) {
      final x = a[i - 1], y = b[j - 1];
      final sub = x == y ? 0.0 : ((_vow.contains(x) && _vow.contains(y)) || _near.contains(x + y) ? 0.5 : 1.0);
      cur[j] = math.min(prev[j - 1] + sub, math.min(prev[j] + _cost(x), cur[j - 1] + _cost(y)));
    }
    prev = cur;
  }
  return prev[n];
}

int _lev(String a, String b) {
  final n = b.length;
  var prev = List<int>.generate(n + 1, (j) => j);
  for (var i = 1; i <= a.length; i++) {
    final cur = List<int>.filled(n + 1, 0);
    cur[0] = i;
    for (var j = 1; j <= n; j++) {
      cur[j] = math.min(prev[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1), math.min(prev[j] + 1, cur[j - 1] + 1));
    }
    prev = cur;
  }
  return prev[n];
}

/// Weights, the same as RANK_WEIGHTS on the web.
const double _wSkel = 2, _wLit = 0.6, _wFreq = 0.2, _maxSkel = 1.5, _wLen = 0.6;

class _Entry {
  _Entry(this.w, this.s, this.f);
  final String w;
  final String s;
  final double f;
}

/// Malayalam words in names or phrases ("ഹന്ന ജോസഫ്" → ഹന്ന, ജോസഫ്), for [ManglishRanker.setOwnWords].
/// Same as the web's `ownWordsFrom`.
List<String> ownWordsFrom(Iterable<String> texts) {
  final out = <String>{};
  for (final t in texts) {
    for (final w in t.replaceAll(RegExp('[\u200c\u200d]'), '').split(RegExp('[^\u0D00-\u0D7F]+'))) {
      if (w.runes.length >= 2) out.add(w);
    }
  }
  return out.toList();
}

/// How common a fix must be (its place in the list) to turn an unknown word into "Check spelling?".
const int _closeTop = 30000;

/// Commonness given to the writer's own words: above every listed word (the most used has 0).
const double _own = 2;

/// One word per line, most used first.
List<String> parseWordList(String text) => text.split('\n').map((w) => w.trim()).where((w) => w.isNotEmpty).toList();

// ---------------------------------------------------------------- compound words (same as the web)

const Map<String, String> _outCons = {
  'ക': 'k', 'ഖ': 'kh', 'ഗ': 'g', 'ഘ': 'gh', 'ച': 'ch', 'ഛ': 'chh', 'ജ': 'j', 'ഝ': 'jh', 'ഞ': 'nj',
  'ട': 'T', 'ഠ': 'Th', 'ഡ': 'D', 'ഢ': 'Dh', 'ണ': 'N', 'ത': 'th', 'ഥ': 'thh', 'ദ': 'd', 'ധ': 'dh', 'ന': 'n',
  'പ': 'p', 'ഫ': 'ph', 'ബ': 'b', 'ഭ': 'bh', 'മ': 'm', 'യ': 'y', 'ര': 'r', 'റ': 'R', 'ല': 'l', 'ള': 'L',
  'വ': 'v', 'ശ': 'S', 'ഷ': 'sh', 'സ': 's', 'ഹ': 'h', 'ഴ': 'zh',
};
const Map<String, String> _outSign = {
  'ാ': 'aa', 'ി': 'i', 'ീ': 'ii', 'ു': 'u', 'ൂ': 'uu', 'െ': 'e', 'േ': 'E', 'ൈ': 'ai', 'ൊ': 'o', 'ോ': 'O', 'ൗ': 'au', 'ൌ': 'au',
};
const Map<String, String> _outInd = {
  'അ': 'a', 'ആ': 'aa', 'ഇ': 'i', 'ഈ': 'ii', 'ഉ': 'u', 'ഊ': 'uu', 'എ': 'e', 'ഏ': 'E', 'ഐ': 'ai', 'ഒ': 'o', 'ഓ': 'O', 'ഔ': 'au',
};
const Map<String, String> _outChillu = {'ൻ': 'n', 'ൺ': 'N', 'ൽ': 'l', 'ൾ': 'L', 'ർ': 'r', 'ം': 'M'};

/// A Malayalam word spelt back in exact Manglish (കാവിൽ → kaavil, നാൾ → naaL), or null when that
/// spelling wouldn't read back to the same word. Same as the web's `spellOut`.
String? spellOut(String word) {
  final ch = word.replaceAll(RegExp('[‌‍]'), '').split('');
  final out = StringBuffer();
  String? at(int i) => i < ch.length ? ch[i] : null;
  void vowelAfter(int Function() get, void Function(int) set) {
    final i = get();
    final nx = at(i + 1);
    if (nx == _virama) {
      out.write('~');
      set(i + 1);
    } else if (nx != null && _outSign.containsKey(nx)) {
      out.write(_outSign[nx]);
      set(i + 1);
    } else {
      out.write('a');
    }
  }

  var i = 0;
  for (; i < ch.length; i++) {
    final c = ch[i];
    if (_outCons.containsKey(c)) {
      if (c == 'ന' && at(i + 1) == _virama && at(i + 2) == 'റ') {
        out.write('nt');
        i += 2;
      } else {
        out.write(_outCons[c]);
      }
      vowelAfter(() => i, (v) => i = v);
    } else if (c == 'ങ' && at(i + 1) == _virama && (at(i + 2) == 'ങ' || at(i + 2) == 'ക')) {
      out.write(at(i + 2) == 'ങ' ? 'ng' : 'nk');
      i += 2;
      vowelAfter(() => i, (v) => i = v);
    } else if (_outInd.containsKey(c)) {
      out.write(_outInd[c]);
    } else if (_outChillu.containsKey(c)) {
      out.write(_outChillu[c]! + (i < ch.length - 1 ? '_' : ''));
    } else {
      return null;
    }
  }
  final s = out.toString();
  return manglishWord(s, natural: false) == ch.join() ? s : null;
}

/// Endings writers join to a word without a space (kaavil|ekku → കാവിലേക്ക്): typed → Malayalam.
const Map<String, String> _endings = {
  'ekku': 'ഏക്ക്', 'ekk': 'ഏക്ക്', 'ilekku': 'ഇലേക്ക്', 'ude': 'ഉടെ', 'ile': 'ഇലെ', 'ilum': 'ഇലും', 'il': 'ഇൽ',
  'um': 'ഉം', 'ode': 'ഓട്', 'odu': 'ഓട്', 'odum': 'ഓടും', 'kal': 'കൾ', 'kalude': 'കളുടെ', 'kalil': 'കളിൽ', 'kale': 'കളെ',
  'ennu': 'എന്ന്', 'enna': 'എന്ന', 'ennum': 'എന്നും', 'aanu': 'ആണ്', 'aayi': 'ആയി', 'ppol': 'പ്പോൾ', 'ppozhum': 'പ്പോഴും',
  'oppam': 'ഒപ്പം', 'kku': 'ക്ക്', 'kkum': 'ക്കും', 'ne': 'നെ', 'ye': 'യെ', 'yil': 'യിൽ', 'yude': 'യുടെ', 'yum': 'യും',
  'yaanu': 'യാണ്', 'vum': 'വും', 'ilninnu': 'ഇൽനിന്ന്',
};
final Map<String, String> _endingOut = {
  for (final e in _endings.entries)
    if (spellOut(e.value) != null) e.key: spellOut(e.value)!,
};
final Set<String> _endingSet = _endings.values.toSet();

/// Compound weights; same as the web's `COMPOUND`.
const double _cMaxD = 0.5, _cPerPiece = 2, _cEnding = -1.5, _cBehind = 1.5;
const int _cTop = 80000, _cMinLength = 7, _cMinPiece = 3;

const Map<String, String> _signInd = {
  'ാ': 'ആ', 'ി': 'ഇ', 'ീ': 'ഈ', 'ു': 'ഉ', 'ൂ': 'ഊ', 'െ': 'എ', 'േ': 'ഏ', 'ൈ': 'ഐ', 'ൊ': 'ഒ', 'ോ': 'ഓ', 'ൗ': 'ഔ',
};
const Map<String, String> _toChillu = {'ന': 'ൻ', 'ണ': 'ൺ', 'ല': 'ൽ', 'ള': 'ൾ', 'ര': 'ർ', 'മ': 'ം'};

/// The ways a word may be two words joined at letter [k], with the join undone (web `splitsAt`).
List<(String, String)> _splitsAt(List<String> ch, int k) {
  final lc = ch.sublist(0, k), rc = ch.sublist(k);
  final l = lc.join(), r = rc.join();
  final last = lc.last, first = rc.first;
  final out = <(String, String)>[];
  final consFirst = _cons.containsKey(first);
  if (_signInd.containsKey(first) && _cons.containsKey(last)) {
    final rest = _signInd[first]! + rc.sublist(1).join();
    if (_toChillu.containsKey(last)) out.add((lc.sublist(0, lc.length - 1).join() + _toChillu[last]!, rest));
    out.add((l + _virama, rest));
  }
  if (consFirst || _ind.containsKey(first)) {
    out.add((l, r));
    if (consFirst && _cons.containsKey(last) && _toChillu.containsKey(last)) out.add((lc.sublist(0, lc.length - 1).join() + _toChillu[last]!, 'അ$r'));
    if (consFirst && last == 'ു') out.add((lc.sublist(0, lc.length - 1).join() + _virama, r));
    if (consFirst && rc.length > 2 && rc[1] == _virama && rc[2] == first) out.add((l, rc.sublist(2).join()));
  }
  return out;
}

final RegExp _vowel1 = RegExp('[aeiou]');
final RegExp _gjtdkc = RegExp('[gjtdkc]');
final RegExp _lrm = RegExp('[lrm]');

/// Whether a typed word may be cut before letter [j] (web `canSplit`).
bool _canSplit(String w, int j) {
  final a = w[j - 1], b = w[j];
  final av = _vowel1.hasMatch(a), bv = _vowel1.hasMatch(b);
  if (av || bv) return !(av && bv);
  if (b == 'h' || (b == 'y' && a != 'l' && a != 'r')) return false;
  if (a == 'n') return !_gjtdkc.hasMatch(b);
  return _lrm.hasMatch(a);
}

class _Piece {
  const _Piece(this.typed, this.out, this.score);
  final String typed, out;
  final double score;
}

final RegExp _gemStart = RegExp(r'^(cch|tth|([bcdfghjklmnprstvwyz])\2)');
final RegExp _gemOut = RegExp(r'^(.{1,3})~\1');
final RegExp _firstKey = RegExp(r'^(chh|thh|ch|th|sh|zh|kh|gh|jh|ph|bh|dh|nj|[A-Za-z])');
final RegExp _vowelStart = RegExp('^[aeiouAEIOU]');

/// Join the pieces' exact spellings as Malayalam joins words (web `joinPieces`).
String _joinPieces(List<_Piece> pieces) {
  var acc = '';
  for (var k = 0; k < pieces.length; k++) {
    final p = pieces[k];
    var out = p.out;
    if (k > 0 && _gemStart.hasMatch(p.typed) && !_gemOut.hasMatch(out)) {
      final first = _firstKey.firstMatch(out)?[0];
      if (first != null && !_vowelStart.hasMatch(first)) out = '$first~$out';
    }
    if (acc.isNotEmpty) {
      final vowelNext = _vowelStart.hasMatch(out);
      if (acc.endsWith('~')) {
        if (vowelNext) {
          acc = acc.substring(0, acc.length - 1);
        } else if (pieces[k - 1].typed.endsWith('u')) {
          acc = '${acc.substring(0, acc.length - 1)}u';
        }
      } else if (RegExp(r'[nNlLrM]$').hasMatch(acc) && vowelNext) {
        if (acc.endsWith('M')) acc = '${acc.substring(0, acc.length - 1)}m';
      } else if (RegExp(r'[nNlLr]$').hasMatch(acc) && !vowelNext) {
        acc += '_';
      }
    }
    acc += out;
  }
  return manglishWord(acc, natural: false);
}

final RegExp _onlyLetters3 = RegExp(r'^[A-Za-z]{3,}$');
final RegExp _piece = RegExp(r'^(ng|nk|mp|nt|nd|nch|nth|rr|thh)');
final RegExp _yStart = RegExp(r'^y(?=[aeiou])');

class ManglishRanker {
  ManglishRanker._(this._idx, this.size, this._ranks);
  final Map<String, List<_Entry>> _idx;
  final Map<String, int> _ranks;

  /// Where a word stands in the list (0 = most used), or -1 when it isn't listed.
  int rankOf(String word) => _ranks[word] ?? -1;

  /// Spelling fixes for a likely typo: the engine's fixes and the known words that sound like it,
  /// the common and close ones first. Same as the web's `rankFixes`.
  List<String> rankFixes(String word, List<String> fixes, {int max = 4}) {
    final cands = [...fixes];
    for (final s in similar(word, max: 3)) {
      if (!cands.contains(s)) cands.add(s);
    }
    final scored = [
      for (var i = 0; i < cands.length; i++)
        (
          c: cands[i],
          i: i,
          score: 0.2 * (_ranks[cands[i]] != null ? -math.log(_ranks[cands[i]]! + 1) : -14) - _lev(word, cands[i]) - 0.3 * (fixes.contains(cands[i]) ? fixes.indexOf(cands[i]) : 2),
        ),
    ];
    scored.sort((a, b) {
      final c = b.score.compareTo(a.score);
      return c != 0 ? c : a.i.compareTo(b.i);
    });
    return scored.take(max).map((x) => x.c).toList();
  }

  /// Common words one letter away from a word nobody knows (ണൽകാൻ → നൽകാൻ), so it can be asked
  /// about as a likely typo; empty when nothing is that close. Same as the web's `closeWords`.
  List<String> closeWords(String word) {
    final w = word.replaceAll(RegExp('[\u200c\u200d]'), '');
    if (_ranks.containsKey(w) || w.runes.length < 3) return const [];
    return similar(w, max: 3).where((c) {
      final r = _ranks[c];
      return r != null && r < _closeTop && _lev(w, c) <= 1;
    }).toList();
  }
  Map<String, List<_Entry>> _ownIdx = {};

  List<_Entry> _bucket(String o) => [...?_ownIdx[o], ...?_idx[o]];

  /// The writer's own words (Story World names…): suggested first when they fit what was typed.
  /// Replaces the previous set.
  void setOwnWords(Iterable<String> words) {
    final next = <String, List<_Entry>>{};
    for (final w in words) {
      final s = scriptKey(w);
      if (s.isEmpty) continue;
      final b = next.putIfAbsent(outline(s), () => []);
      if (!b.any((e) => e.w == w)) b.add(_Entry(w, s, _own));
    }
    _ownIdx = next;
  }

  /// How many words the list holds.
  final int size;

  /// Build in one go (tests).
  factory ManglishRanker.of(List<String> words) {
    final idx = <String, List<_Entry>>{};
    final ranks = <String, int>{};
    _add(idx, words, 0, words.length, ranks);
    return ManglishRanker._(idx, words.length, ranks);
  }

  /// Build a slice at a time, yielding to the app between slices so typing never waits.
  static Future<ManglishRanker> build(List<String> words, {int slice = 4000}) async {
    final idx = <String, List<_Entry>>{};
    final ranks = <String, int>{};
    for (var i = 0; i < words.length; i += slice) {
      _add(idx, words, i, i + slice, ranks);
      await Future<void>.delayed(Duration.zero);
    }
    return ManglishRanker._(idx, words.length, ranks);
  }

  static void _add(Map<String, List<_Entry>> idx, List<String> words, int start, int end, Map<String, int> ranks) {
    for (var i = start; i < end && i < words.length; i++) {
      final w = words[i];
      ranks.putIfAbsent(w, () => i);
      final s = scriptKey(w);
      if (s.isEmpty) continue;
      idx.putIfAbsent(outline(s), () => []).add(_Entry(w, s, -math.log(i + 1)));
    }
  }

  /// Known words that fit a Manglish word, best first.
  List<String> lookup(String typed, {int max = 8}) => _scored(typed).take(max).map((x) => x.$1).toList();

  /// Known words that fit, best first, with their scores and sound distance (web `scored`).
  List<(String, double, double)> _scored(String typed) {
    final word = foldCaps(typed);
    final keys = latinKeys(word);
    final literal = manglishWord(word);
    final literalHalf = literal.replaceAll(RegExp(r'ു$'), '്');
    final lens = latinLengths(word);
    final scores = <String, double>{};
    final dists = <String, double>{};
    for (final o in keys.map(outline).toSet()) {
      for (final e in _bucket(o)) {
        if (scores.containsKey(e.w)) continue;
        final es = e.s.replaceAll(_yStart, '');
        var d = double.infinity;
        final ev = es.isNotEmpty && _vow.contains(es[0]);
        for (final k in keys) {
          final kv = k.isNotEmpty && _vow.contains(k[0]);
          d = math.min(d, _skelDist(k, e.s) + (kv == ev ? 0 : 1));
        }
        if (d > _maxSkel) continue;
        dists[e.w] = d;
        scores[e.w] = -_wSkel * d - _wLit * math.min(_lev(literal, e.w), _lev(literalHalf, e.w)) + _wFreq * e.f - _wLen * _lev(lens, scriptLengths(e.w));
      }
    }
    // best first; equal scores keep list order (most used first), like the web's stable sort
    final list = scores.keys.toList();
    final order = {for (var i = 0; i < list.length; i++) list[i]: i};
    list.sort((a, b) {
      final c = scores[b]!.compareTo(scores[a]!);
      return c != 0 ? c : order[a]!.compareTo(order[b]!);
    });
    return [for (final w in list) (w, scores[w]!, dists[w]!)];
  }

  // ---- compound words: a long word typed as known words (and endings) run together
  final Map<String, _Piece?> _pieceCache = {};

  _Piece? _pieceOf(String typed) {
    if (_pieceCache.containsKey(typed)) return _pieceCache[typed];
    _Piece? found;
    final maxD = typed.length <= 4 ? 0.0 : _cMaxD;
    for (final c in _scored(typed).take(3)) {
      if (c.$3 > maxD) break;
      final r = _ranks[c.$1];
      if (r == null || r >= _cTop || c.$1.length < 2) continue;
      if (_lev(manglishWord(typed), c.$1) > math.max(1, c.$1.length ~/ 4)) continue;
      final out = spellOut(c.$1);
      if (out != null) {
        found = _Piece(typed, out, c.$2);
        break;
      }
    }
    if (_pieceCache.length > 4000) _pieceCache.clear();
    _pieceCache[typed] = found;
    return found;
  }

  /// A long word nobody listed, read as known words run together (palanaalalanja → പലനാളലഞ്ഞ), or null.
  String? compound(String typed) => _compoundScored(typed)?.$1;

  (String, double)? _compoundScored(String typed) {
    final w = foldCaps(typed);
    if (!RegExp(r'^[a-z]+$').hasMatch(w) || w.length < _cMinLength || w.length > 40) return null;
    final n = w.length;
    final best = List<(double, List<_Piece>)?>.filled(n + 1, null);
    best[0] = (0.0, <_Piece>[]);
    for (var i = _cMinPiece; i <= n; i++) {
      for (var j = 0; j <= i - 2; j++) {
        if (j > 0 && !_canSplit(w, j)) continue;
        final prev = best[j];
        if (prev == null || prev.$2.length >= 3) continue;
        final t = w.substring(j, i);
        _Piece? p;
        final e = j > 0 ? _endingOut[t] : null;
        if (e != null) {
          p = _Piece(t, e, _cEnding);
        } else if (t.length >= _cMinPiece) {
          p = _pieceOf(t);
        }
        if (p == null) continue;
        final score = prev.$1 + p.score - _cPerPiece;
        final cur = best[i];
        if (cur == null || score > cur.$1) best[i] = (score, [...prev.$2, p]);
      }
    }
    final b = best[n];
    if (b == null || b.$2.length < 2) return null;
    final ml = _joinPieces(b.$2);
    if (RegExp('[A-Za-z~_]').hasMatch(ml)) return null;
    final sk = scriptKey(ml);
    var d = double.infinity;
    for (final k in latinKeys(w)) {
      d = math.min(d, _skelDist(k, sk));
    }
    return d == 0 ? (ml, b.$1) : null;
  }

  /// Whether a Malayalam word is listed, or is two or three listed words joined (കാവിലമ്മ).
  bool isKnown(String word) {
    final w = word.replaceAll(RegExp('[\u200c\u200d]'), '');
    return _ranks.containsKey(w) || _joins(w, 3);
  }

  bool _listed(String w) {
    final r = _ranks[w];
    return r != null && r < _cTop && w.length >= 2;
  }

  bool _joins(String w, int left) {
    if (left < 2) return false;
    final ch = w.split('');
    for (var k = 2; k <= ch.length - 2; k++) {
      for (final (a, b) in _splitsAt(ch, k)) {
        if (!_listed(a)) continue;
        if (_listed(b) || _endingSet.contains(b) || _joins(b, left - 1)) return true;
      }
    }
    return false;
  }

  /// Known words that sound like a Malayalam word (കര്യം → കാര്യം): spelling suggestions for a
  /// word the dictionary doesn't know. Same as the web's `similar`.
  List<String> similar(String word, {int max = 6}) {
    final w = word.replaceAll(RegExp('[\u200c\u200d]'), '');
    final s = scriptKey(w);
    if (s.isEmpty) return const [];
    final scores = <String, double>{};
    for (final e in _bucket(outline(s))) {
      if (e.w == w || scores.containsKey(e.w)) continue;
      final d = _skelDist(s, e.s);
      if (d > _maxSkel) continue;
      final l = _lev(w, e.w);
      if (l > 2) continue;
      scores[e.w] = -_wSkel * d - _wLit * l + _wFreq * e.f;
    }
    final list = scores.keys.toList();
    final order = {for (var i = 0; i < list.length; i++) list[i]: i};
    list.sort((a, b) {
      final c = scores[b]!.compareTo(scores[a]!);
      return c != 0 ? c : order[a]!.compareTo(order[b]!);
    });
    return list.take(max).toList();
  }

  /// The offline suggestion list: known words first, then the letter readings (never dropped).
  List<String> suggest(String typed, {int max = 6}) {
    // capitals that don't mean a letter (Kerala, TV, YouTube) are read as small letters
    final word = foldCaps(typed);
    final out = <String>[];
    void add(String s) {
      if (s.isNotEmpty && !out.contains(s)) out.add(s);
    }

    final fixed = manglishCommon[word];
    if (fixed != null) add(fixed);
    if (!_onlyLetters3.hasMatch(word) || _piece.hasMatch(word)) {
      manglishCandidates(word, max: max).forEach(add);
      return out.take(max).toList();
    }
    final exact = exactReading(word);
    if (exact != null) add(exact);
    final found = _scored(word);
    final c = exact != null ? null : _compoundScored(word);
    final joined = c?.$1;
    final joinedScore = c?.$2 ?? double.negativeInfinity;
    final lead = joined != null && !_ranks.containsKey(manglishWord(word)) && (found.isEmpty || found.first.$3 > _cMaxD);
    if (lead) add(joined);
    for (final s in found.take(max)) {
      add(s.$1);
      if (joined != null && !lead && joinedScore > found.first.$2 - _cBehind) add(joined);
    }
    manglishCandidates(word, max: max).forEach(add);
    final lit = manglishWord(word);
    final keep = math.min(max, 6);
    if (!out.take(keep).contains(lit)) {
      out.remove(lit);
      out.insert(math.min(keep - 1, out.length), lit);
    }
    return out.take(max).toList();
  }
}

// ---------------------------------------------------------------- merging Google's list

const Map<String, (String, String)> _longSign = {'ാ': ('a', ''), 'ീ': ('i', 'ി'), 'ൂ': ('u', 'ു')};
const Map<String, (String, String)> _longInd = {'ആ': ('a', 'അ'), 'ഈ': ('i', 'ഇ'), 'ഊ': ('u', 'ഉ')};
const Map<String, String> _shortQ = {'ി': 'i', 'ു': 'u', 'ൃ': 'ri', 'െ': 'e', 'ൊ': 'o', 'േ': 'e', 'ോ': 'o', 'ൈ': 'ai', 'ൌ': 'au', 'ൗ': 'au'};
const Map<String, String> _indQ = {'അ': 'a', 'ഇ': 'i', 'ഉ': 'u', 'എ': 'e', 'ഏ': 'e', 'ഒ': 'o', 'ഓ': 'o', 'ഐ': 'ai', 'ഔ': 'au', 'ഋ': 'ri'};
final RegExp _joiners = RegExp('[‌‍]');

/// Google's spelling with the vowel lengths the writer typed: a long ാ, ീ or ൂ where the writer typed a
/// single a, i or u becomes short (palanaalalanja: പലനാലാളഞ്ഞ → പലനാലളഞ്ഞ). Null when it already has
/// the typed lengths or its vowels can't be matched one to one. Same as the web's `withTypedLengths`.
String? withTypedLengths(String typed, String ml) {
  final groups = [
    for (final m in RegExp('[aeiou]+').allMatches(foldCaps(typed).toLowerCase()))
      (m[0]![0], m[0]!.length > 1 && !_diphthong.hasMatch(m[0]!)),
  ];
  final ch = ml.replaceAll(_joiners, '').split('');
  final vs = <(int, String, bool)>[]; // where each vowel sits (-1 for the inherent a), its quality, long
  for (var i = 0; i < ch.length; i++) {
    final c = ch[i];
    if (_cons.containsKey(c)) {
      final nx = i + 1 < ch.length ? ch[i + 1] : null;
      if (nx == _virama) {
        i++;
        continue;
      }
      if (nx != null && _longSign.containsKey(nx)) {
        vs.add((i + 1, _longSign[nx]!.$1, true));
        i++;
      } else if (nx != null && _shortQ.containsKey(nx)) {
        vs.add((i + 1, _shortQ[nx]!, false));
        i++;
      } else {
        vs.add((-1, 'a', false));
      }
    } else if (_longInd.containsKey(c)) {
      vs.add((i, _longInd[c]!.$1, true));
    } else if (_indQ.containsKey(c)) {
      vs.add((i, _indQ[c]!, false));
    }
  }
  if (groups.length == vs.length + 1 && !groups.last.$2) groups.removeLast();
  if (groups.length != vs.length) return null;
  var changed = false;
  for (var k = 0; k < vs.length; k++) {
    final t = groups[k], v = vs[k];
    if (!v.$3 || t.$2 || t.$1 != v.$2 || v.$1 < 0) continue;
    final c = ch[v.$1];
    ch[v.$1] = _longSign.containsKey(c) ? _longSign[c]!.$2 : _longInd[c]!.$2;
    changed = true;
  }
  return changed ? ch.join() : null;
}

/// The online suggestion list: Google's spellings merged with Litma's. Same as the web's `mergeOnline`:
/// Google leads, except (owner, 29 Nov 2026) when its first spelling adds a long vowel the writer didn't
/// type and isn't a known word ([known]; null keeps Google's order). Then the writer's own reading comes
/// first, then Google's spellings with the typed vowel lengths (or a known offline word with them), then
/// Google's list and the offline ones. Capitals that spell exactly (kaLam) lead as before.
List<String> mergeOnline(String word, List<String> google, {List<String> offline = const [], bool Function(String)? known}) {
  final g = google.map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
  final head = <String>[];
  final exact = exactReading(word);
  if (exact != null) {
    head.add(exact);
  } else if (g.isNotEmpty && known != null && !manglishCommon.containsKey(foldCaps(word))) {
    final first = g.first;
    final fixed = withTypedLengths(word, first);
    if (fixed != null && !known(first.replaceAll(_joiners, ''))) {
      // the offline list's best when it spells the same sounds with the typed lengths (a compound of
      // known words: പലനാളലഞ്ഞ), else the letter reading
      final letters = manglishWord(foldCaps(word));
      final best = offline.isEmpty ? null : offline.first;
      final own = best != null && known(best) && scriptKey(best) == scriptKey(letters) && scriptLengths(best) == scriptLengths(letters) ? best : letters;
      head.add(own);
      final key = scriptKey(own), lens = scriptLengths(own);
      for (final s in g) {
        final t = withTypedLengths(word, s) ?? s.replaceAll(_joiners, '');
        if (head.length < 3 && !head.contains(t) && scriptKey(t) == key && scriptLengths(t) == lens) head.add(t);
      }
      if (head.length == 1) {
        for (final c in offline) {
          if (c != own && known(c) && scriptLengths(c) == lens) {
            head.add(c);
            break;
          }
        }
      }
    }
  }
  return <String>{...head, ...g, ...offline}.toList();
}
