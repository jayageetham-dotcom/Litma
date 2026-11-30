/// The writer's own words ("Add to my words") and the words they use in their other works: never
/// marked by the spelling check. Same as the web's lib/spell.ts.
///
/// - Own words are kept with the account (`profiles.preferences.myWords`, at most [myWordsMax]),
///   so every device knows them; the list this phone kept before (`litma:my-words`) is merged into
///   the account once, and this phone's copy follows the account from then on.
/// - Learned words come from the text this phone already keeps (the offline copy): words in two of
///   the writer's other works, or used three times across them. Nothing is sent anywhere.
library;

import 'dart:async';

import 'package:shared_preferences/shared_preferences.dart';

import 'spell_words.dart';
import 'store.dart';

class MyWords {
  MyWords(this.store, this.prefs) : _mine = (prefs.getStringList(deviceKey) ?? const <String>[]).toSet();

  final Store store;
  final SharedPreferences prefs;
  static const deviceKey = 'litma:my-words';

  Set<String> _mine;
  Future<void>? _loaded;
  Set<String> _learned = const {};
  String? _learnedFor;

  /// The writer's own words (starts loading the account's list once).
  Set<String> get words {
    unawaited(load());
    return _mine;
  }

  /// Words from the writer's other works (after [learnFrom]).
  Set<String> get learned => _learned;

  Future<void> _writeDevice(Iterable<String> words) => prefs.setStringList(deviceKey, words.toList());

  /// Load the account's words (once per visit) and merge this phone's old list into them.
  Future<void> load() {
    final uid = store.userId;
    if (uid == null) return Future.value();
    return _loaded ??= () async {
      final p = await store.getProfile(uid).catchError((_) => null);
      if (p == null) {
        _loaded = null;
        return;
      }
      final account = _accountList(p.preferences);
      final merged = mergeMyWords([account, prefs.getStringList(deviceKey)]);
      _mine = merged.toSet();
      if (merged.length != account.length) {
        await store.updateProfile(uid, {'preferences': {...p.preferences, 'myWords': merged}}).catchError((_) {});
      }
      await _writeDevice(merged);
    }();
  }

  static List<String> _accountList(Map<String, dynamic> preferences) {
    final l = preferences['myWords'];
    return l is List ? [for (final w in l) if (w is String) w] : <String>[];
  }

  /// Add to my words: never marked again, on every device. False when it was already there.
  Future<bool> add(String raw) async {
    final w = plainWord(raw);
    if (w.isEmpty || _mine.contains(w)) return false;
    _mine = mergeMyWords([_mine, [w]]).toSet();
    await _save(w, true);
    return true;
  }

  Future<void> remove(String raw) async {
    final w = plainWord(raw);
    if (!_mine.contains(w)) return;
    _mine = {..._mine}..remove(w);
    await _save(w, false);
  }

  /// The latest account list with this word added or taken out.
  Future<void> _save(String word, bool add) async {
    final uid = store.userId;
    if (uid == null) return _writeDevice(_mine);
    await load();
    final p = await store.getProfile(uid).catchError((_) => null);
    if (p == null) return _writeDevice(_mine);
    final account = _accountList(p.preferences);
    final next = add ? mergeMyWords([account, [word]]) : account.where((w) => w != word).toList();
    _mine = next.toSet();
    await _writeDevice(_mine);
    await store.updateProfile(uid, {'preferences': {...p.preferences, 'myWords': next}}).catchError((_) {});
  }

  /// Learn the words of the writer's works other than [openId] (once per open work).
  Future<void> learnFrom(String? openId) async {
    final key = openId ?? '';
    if (_learnedFor == key) return;
    _learnedFor = key;
    final texts = await store.writerTexts();
    if (_learnedFor != key) return;
    _learned = learnWords([for (final t in texts) if (t.id != openId) t.text]);
  }
}
