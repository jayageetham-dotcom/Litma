import 'dart:convert';
import 'dart:io';
// LocaleStringAttribute comes from dart:ui; newer Flutter also re-exports it from material
// ignore: unnecessary_import
import 'dart:ui' show LocaleStringAttribute;

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:litma/core/i18n.dart';
import 'package:litma/core/theme.dart';
import 'package:litma/data/spell.dart';
import 'package:litma/editor/suggestion_rows.dart';

/// What screen readers (TalkBack, VoiceOver) get from the rows above the keyboard: one button per
/// spelling with a Malayalam label, Add to my words (Close for a broken letter) by name with its hint, and the spelling row
/// announced when it appears.

Map<String, dynamic> strings(String code) => jsonDecode(File('assets/i18n/$code.json').readAsStringSync()) as Map<String, dynamic>;

String check(String key, [String code = 'en']) => (strings(code)['check'] as Map<String, dynamic>)[key] as String;

Future<void> pump(WidgetTester t, Widget row, {String locale = 'en'}) async {
  await t.pumpWidget(MaterialApp(
    theme: litmaTheme(Brightness.light),
    home: I18n(
      strings: Strings(locale, strings(locale), strings('en')),
      child: Scaffold(body: Align(alignment: Alignment.topLeft, child: SizedBox(width: 420, height: 46, child: row))),
    ),
  ));
  await settle(t);
}

/// Let the chips fade in: each starts after a short timer, and its animation runs from the next
/// frame, so step the clock in a few frames (one long pump would end before the fade starts).
Future<void> settle(WidgetTester t) async {
  for (var k = 0; k < 6; k++) {
    await t.pump(const Duration(milliseconds: 250));
  }
}

const broken = SpellIssue(4, 9, 'ദു:ഖം', SpellKind.unicode, ['ദുഃഖം', 'ദുഖം']);
const suspect = SpellIssue(0, 5, 'പോയീ', SpellKind.suspect, ['പോയി']);
const unknown = SpellIssue(0, 5, 'കര്യം', SpellKind.unknown, []);

bool malayalam(SemanticsNode node) =>
    node.getSemanticsData().attributedLabel.attributes.any((a) => a is LocaleStringAttribute && a.locale.languageCode == 'ml');

void main() {
  testWidgets('spelling row: each spelling is one button read in Malayalam, and a tap uses it', (t) async {
    final h = t.ensureSemantics();
    String? fixed;
    await pump(t, SpellRow(issue: broken, onFix: (f) => fixed = f, onAdd: () {}));
    final first = t.getSemantics(find.byKey(const ValueKey('spell-fix-0')));
    expect(first, containsSemantics(label: 'ദുഃഖം', isButton: true, hasTapAction: true));
    expect(malayalam(first), isTrue);
    expect(t.getSemantics(find.byKey(const ValueKey('spell-fix-1'))), containsSemantics(label: 'ദുഖം', isButton: true));
    await t.tap(find.byKey(const ValueKey('spell-fix-1')));
    expect(fixed, 'ദുഖം');
    h.dispose();
  });

  testWidgets('spelling row: one Add to my words, named with its hint; no Ignore or Keep', (t) async {
    final h = t.ensureSemantics();
    var added = false;
    await pump(t, SpellRow(issue: suspect, onFix: (_) {}, onAdd: () => added = true));
    expect(
      t.getSemantics(find.byKey(const ValueKey('spell-add'))),
      containsSemantics(label: check('addMine'), hint: check('addMineHint'), isButton: true, hasTapAction: true),
    );
    expect(find.byKey(const ValueKey('spell-ignore')), findsNothing);
    expect(find.byKey(const ValueKey('spell-keep')), findsNothing);
    await t.tap(find.byKey(const ValueKey('spell-add')));
    expect(added, isTrue);
    h.dispose();
  });

  testWidgets('spelling row: announced when it appears; a broken letter gets Close, not Add to my words', (t) async {
    final h = t.ensureSemantics();
    await pump(t, SpellRow(issue: broken, onFix: (_) {}, onAdd: () {}));
    final kind = (strings('en')['check'] as Map<String, dynamic>)['kind']['unicode'] as String;
    expect(
      t.getSemantics(find.byKey(const ValueKey('spell-row'))),
      containsSemantics(isLiveRegion: true, label: check('announceTouch').replaceAll('{kind}', kind).replaceAll('{word}', 'ദു:ഖം')),
    );
    expect(find.byKey(const ValueKey('spell-add')), findsNothing);
    expect(t.getSemantics(find.byKey(const ValueKey('spell-close'))), containsSemantics(label: check('close'), hint: check('closeHint'), isButton: true));
    h.dispose();
  });

  testWidgets('spelling row: Malayalam interface strings when the app is in Malayalam', (t) async {
    final h = t.ensureSemantics();
    await pump(t, SpellRow(issue: suspect, onFix: (_) {}, onAdd: () {}), locale: 'ml');
    expect(t.getSemantics(find.byKey(const ValueKey('spell-add'))), containsSemantics(label: check('addMine', 'ml'), hint: check('addMineHint', 'ml')));
    h.dispose();
  });

  testWidgets('Manglish row: spellings read in Malayalam, the one a space takes is selected', (t) async {
    final h = t.ensureSemantics();
    String? picked;
    var english = false;
    await pump(t, ManglishRow(word: 'avan', candidates: const ['അവൻ', 'അവന'], onKeepEnglish: () => english = true, onPick: (c) => picked = c));
    final best = t.getSemantics(find.byKey(const ValueKey('manglish-0')));
    expect(best, containsSemantics(label: 'അവൻ', isButton: true, isSelected: true, hasTapAction: true));
    expect(malayalam(best), isTrue);
    final keepAria = (strings('en')['manglish'] as Map<String, dynamic>)['keepEnglishAria'] as String;
    expect(t.getSemantics(find.byKey(const ValueKey('manglish-keep'))), containsSemantics(label: keepAria.replaceAll('{word}', 'avan'), isButton: true));
    await t.tap(find.byKey(const ValueKey('manglish-1')));
    expect(picked, 'അവന');
    await t.tap(find.byKey(const ValueKey('manglish-keep')));
    expect(english, isTrue);
    h.dispose();
  });

  testWidgets('unknown word: Suggest shows sound-alike words on request, and a tap uses one', (t) async {
    String? fixed;
    var asked = 0;
    await pump(t, SpellRow(issue: unknown, onFix: (f) => fixed = f, onAdd: () {}, onSuggest: () async {
      asked++;
      return ['കാര്യം', 'കരം'];
    }));
    // nothing is offered until the writer asks
    expect(find.byKey(const ValueKey('spell-fix-0')), findsNothing);
    expect(find.text(check('suggest')), findsOneWidget);
    await t.tap(find.byKey(const ValueKey('spell-suggest')));
    await settle(t);
    expect(asked, 1);
    expect(find.byKey(const ValueKey('spell-suggest')), findsNothing);
    await t.tap(find.byKey(const ValueKey('spell-fix-0')));
    expect(fixed, 'കാര്യം');
  });

  testWidgets('unknown word: no close words says so; marks with their own spellings have no Suggest', (t) async {
    await pump(t, SpellRow(issue: unknown, onFix: (_) {}, onAdd: () {}, onSuggest: () async => const <String>[]));
    await t.tap(find.byKey(const ValueKey('spell-suggest')));
    await settle(t);
    expect(find.text(check('noSimilar')), findsOneWidget);
    await pump(t, SpellRow(issue: suspect, onFix: (_) {}, onAdd: () {}, onSuggest: () async => const ['x']));
    expect(find.byKey(const ValueKey('spell-suggest')), findsNothing);
  });
}
