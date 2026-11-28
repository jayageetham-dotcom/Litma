import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:litma/data/forms.dart';
import 'package:litma/editor/docx.dart';

// Tester's edge cases for the journal helpers, the same inputs as scripts/journal-lab/journal-edge.ts
// (web), so the phone and the web give the same answers. Cases marked `skip:` are open findings in
// docs/work/journals.md (Tests); findings 1, 2 and 6 are fixed and their tests run (flutter-dev).

Json _sb(String variant, [String? text]) => {
      'type': 'styledBlock',
      'attrs': {'variant': variant},
      if (text != null)
        'content': [
          {'type': 'text', 'text': text}
        ],
    };

Json _p(String text) => {
      'type': 'paragraph',
      'content': [
        {'type': 'text', 'text': text}
      ],
    };

Json _doc(List<Object?> blocks) => {'type': 'doc', 'content': blocks};

String _documentXml(Uint8List bytes) {
  final d = ByteData.sublistView(bytes);
  var at = 0;
  while (at + 30 <= bytes.length && d.getUint32(at, Endian.little) == 0x04034b50) {
    final size = d.getUint32(at + 18, Endian.little);
    final nameLen = d.getUint16(at + 26, Endian.little);
    final extra = d.getUint16(at + 28, Endian.little);
    final name = utf8.decode(bytes.sublist(at + 30, at + 30 + nameLen));
    final start = at + 30 + nameLen + extra;
    if (name == 'word/document.xml') return utf8.decode(bytes.sublist(start, start + size));
    at = start + size;
  }
  return '';
}

void main() {
  final day = DateTime(2026, 11, 28, 9, 30);

  test('midnight, year end, leap day, every weekday', () {
    expect(todayLine(DateTime(2026, 11, 28)), '2026 നവംബർ 28, ശനിയാഴ്ച');
    expect(todayLine(DateTime(2026, 11, 28, 23, 59, 59, 999)), '2026 നവംബർ 28, ശനിയാഴ്ച');
    expect(sameDay(DateTime(2026, 11, 28), DateTime(2026, 11, 28, 23, 59, 59, 999)), isTrue);
    expect(sameDay(DateTime(2026, 11, 28, 23, 59), DateTime(2026, 11, 29)), isFalse);
    expect(todayLine(DateTime(2026, 12, 31)), '2026 ഡിസംബർ 31, വ്യാഴാഴ്ച');
    expect(todayLine(DateTime(2028, 2, 29)), '2028 ഫെബ്രുവരി 29, ചൊവ്വാഴ്ച');
    expect(journalDay(DateTime(2028, 2, 29)), (day: 29, month: 'ഫെബ്രു', weekday: 'ചൊവ്വ'));
    expect(shortDate(DateTime(2026, 12, 31, 23), DateTime(2027, 1, 1, 0, 5)), '31 ഡിസം 2026');
    expect(shortDate(DateTime(2027, 1, 1), DateTime(2026, 12, 31)), '1 ജനു 2027');
    expect([monthLine(DateTime(2026, 12, 31)), monthLine(DateTime(2027, 1, 1))], ['2026 ഡിസംബർ', '2027 ജനുവരി']);
    expect([for (var i = 0; i < 7; i++) journalDay(DateTime(2026, 11, 29 + i)).weekday], ['ഞായർ', 'തിങ്കൾ', 'ചൊവ്വ', 'ബുധൻ', 'വ്യാഴം', 'വെള്ളി', 'ശനി']);
    for (var m = 1; m <= 12; m++) {
      expect(monthLine(DateTime(2026, m, 15)).contains(RegExp('[‌‍]')), isFalse);
    }
  });

  test('untitled journals: the forms of the date and old titles', () {
    final c = day.toUtc();
    expect(isUntitledJournal('2026 നവംബർ 28, ശനിയാഴ്‌ച', c), isTrue, reason: 'old ICU web title');
    expect(isUntitledJournal('2026 ഒക്‌ടോബർ 4, ഞായറാഴ്‌ച', DateTime(2026, 10, 4, 8).toUtc()), isTrue);
    expect(isUntitledJournal('2026 നവം‍ബർ 28, ശനിയാഴ്ച', c), isTrue, reason: 'stray ZWJ');
    expect(isUntitledJournal('2026 നവംബർ 28, ശനിയാഴ്ച', c), isTrue, reason: 'NBSP');
    expect(isUntitledJournal('2026  നവംബർ 28,  ശനിയാഴ്ച', c), isTrue);
    expect(isUntitledJournal('28 നവം‌', c), isTrue);
    expect(isUntitledJournal('  പുതിയ ഡയറി ', c), isTrue);
    expect(isUntitledJournal('പുതിയ ജേ‌ണൽ', c), isTrue);
    expect(isUntitledJournal('2026 നവംബർ 28, ശനിയാഴ്ച: മഴ', c), isFalse);
    expect(isUntitledJournal('2026 നവംബർ 28', c), isFalse);
    expect(isUntitledJournal('Rainy Saturday', c), isFalse);
    expect(isUntitledJournal('mazha', c), isFalse);
    expect(isUntitledJournal('28', c), isFalse);
    expect(isUntitledJournal('പുതിയ ചെറുകഥ', c), isFalse);
  });

  test('a journal started 01:30 in Kerala is the 28th on a Kerala phone, by its UTC created_at', () {
    // 2026-11-27T20:00Z; only meaningful when the test runs in Asia/Kolkata, so check the rule instead:
    final created = DateTime.utc(2026, 11, 27, 20);
    expect(isUntitledJournal(journalTitle(created), created), isTrue, reason: 'the title the phone gave it is its own local day');
  });

  test('date lines and the card preview for old journals', () {
    expect(isDateLine(todayLine(DateTime(2026, 11, 28))), isTrue);
    expect(isDateLine('2026 നവംബർ 28, ശനിയാഴ്‌ച'), isTrue);
    expect(isDateLine(''), isFalse);
    final c = day.toUtc();
    expect(
      journalPreview('പുതിയ ഡയറി', c, ['2026 നവംബർ 3, ചൊവ്വാഴ്‌ച', 'അപ്പാപ്പൻ കടപ്പുറത്ത് നടക്കാൻ പോയി.', 'തിരകൾ വലുതായിരുന്നു.']),
      (heading: 'അപ്പാപ്പൻ കടപ്പുറത്ത് നടക്കാൻ പോയി.', body: 'തിരകൾ വലുതായിരുന്നു.'),
    );
    expect(
      journalPreview('പുതിയ ഡയറി', c, ['പുതിയ ഡയറി', '2026 നവംബർ 3, ചൊവ്വാഴ്‌ച', 'ഫാത്തിമ ടീച്ചർ ബസ് സ്റ്റോപ്പിൽ.']),
      (heading: 'ഫാത്തിമ ടീച്ചർ ബസ് സ്റ്റോപ്പിൽ.', body: ''),
    );
    expect(
      journalPreview(journalTitle(DateTime(2026, 11, 28)), c, ['2026 നവംബർ 28, ശനിയാഴ്ച', 'ഒന്ന്.', '2026 നവംബർ 29, ഞായറാഴ്ച', 'രണ്ട്.']),
      (heading: 'ഒന്ന്.', body: 'രണ്ട്.'),
    );
    expect(journalPreview('', c, ['2026 നവംബർ 28, ശനിയാഴ്ച', '2026 നവംബർ 29, ഞായറാഴ്ച']), (heading: null, body: ''));
    expect(journalPreview('', c, ['   ', '\t', 'ജോസഫ് ചേട്ടൻ വന്നു.']), (heading: 'ജോസഫ് ചേട്ടൻ വന്നു.', body: ''));
    expect(journalPreview('Trip 2026', c, ['Trip 2026', 'Kochi metro-യിൽ 3 stations.']), (heading: 'Trip 2026', body: 'Kochi metro-യിൽ 3 stations.'));
    expect(journalPreview('ഒക്‌ടോബർ മഴ', c, ['ഒക്ടോബർ മഴ', 'ഇടവപ്പാതി.']), (heading: 'ഒക്ടോബർ മഴ', body: 'ഇടവപ്പാതി.'));
  });

  test("a writer's own line with a year and a month is not a date line", () {
    expect(isDateLine('2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി.'), isFalse);
    expect(isDateLine('1998 മേയ് മാസം ഇക്കയുടെ കല്യാണം.'), isFalse);
    expect(isDateLine('2018 ഓഗസ്റ്റിലെ വെള്ളപ്പൊക്കം'), isFalse);
    expect(
      journalPreview('', day.toUtc(), ['2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി.', 'ഇന്ന് ഒരു വർഷം.']),
      (heading: '2025 ജനുവരിയിൽ ഞാൻ ജോലി തുടങ്ങി.', body: 'ഇന്ന് ഒരു വർഷം.'),
    );
  });

  test('keep rule: empty, whitespace, nested text, datelines', () {
    final c = day.toUtc();
    final starter = starterContent(DocKind.diary, now: day);
    Json withBlocks(List<Object?> more) => _doc([...(starter['content'] as List), ...more]);
    bool keep(String title, Json? content) => keepOnClose(title: title, kind: DocKind.diary, content: content, createdAt: c);
    expect(keep(journalTitle(day), null), isFalse);
    expect(keep('', starter), isFalse);
    expect(keep('2026 നവംബർ 28, ശനിയാഴ്‌ച', starter), isFalse);
    expect(keep('28 നവം', starter), isFalse);
    expect(keep('2026 നവംബർ 27, വെള്ളിയാഴ്ച', starter), isTrue, reason: "another day's date: the writer chose it");
    expect(keep(journalTitle(day), withBlocks([_p('   ')])), isFalse);
    expect(
      keep(journalTitle(day), withBlocks([
        {
          'type': 'bulletList',
          'content': [
            {
              'type': 'listItem',
              'content': [_p('പാൽ, മുട്ട')]
            }
          ]
        }
      ])),
      isTrue,
    );
    expect(
      keep(journalTitle(day), withBlocks([
        {
          'type': 'blockquote',
          'content': [_p('ഉമ്മ പറഞ്ഞത്')]
        }
      ])),
      isTrue,
    );
    expect(keep(journalTitle(day), _doc([_sb('title', 'കല്യാണം')])), isTrue);
    expect(keep(journalTitle(day), withBlocks([_sb('dateline', todayLine(DateTime(2026, 11, 29)))])), isFalse, reason: 'a second New entry date only');
    expect(keepOnClose(title: journalTitle(day), kind: DocKind.diary, content: starter), isTrue, reason: 'without createdAt the date counts as a title');
    expect(keep(journalTitle(day), withBlocks([_p('innu mazha')])), isTrue);
    expect(keep(journalTitle(day), withBlocks([_p('42')])), isTrue);
    expect(keep(journalTitle(day), withBlocks([_p('…')])), isTrue);
    expect(keepOnClose(title: 'പുതിയ ചെറുകഥ', kind: DocKind.story, content: _doc([_p('ഒരിടത്ത്')])), isTrue);
    expect(keepOnClose(title: journalTitle(day), kind: DocKind.story, content: starterContent(DocKind.story), createdAt: c), isTrue);
  });

  test("keep rule: the writer's words in the date line keep the journal", () {
    final c = day.toUtc();
    bool keep(Json content) => keepOnClose(title: journalTitle(day), kind: DocKind.diary, content: content, createdAt: c);
    expect(keep(_doc([_sb('title'), _sb('dateline', '${todayLine(day)} ഇന്ന് നല്ല മഴയായിരുന്നു')])), isTrue);
    expect(keep(_doc([_sb('title'), _sb('dateline', 'അച്ഛൻ പാടത്ത് പോയി')])), isTrue);
    expect(keep(_doc([_sb('title'), _sb('dateline', '${todayLine(day)}, കോഴിക്കോട്')])), isTrue, reason: 'a place added to the date');
  });

  test('round 2: only whole dates are date lines; a date line with more keeps the journal', () {
    expect(isDateLine('2026, നവംബർ 3, ചൊവ്വാഴ്\u200cച'), isTrue, reason: 'old CLDR form');
    expect(isDateLine('2026 നവംബർ 28 ശനിയാഴ്ച'), isTrue);
    expect(isDateLine('  2026  നവംബർ\u00a028,  ശനിയാഴ്ച  '), isTrue);
    expect(isDateLine('2026 ഒക്\u200cടോബർ 4, ഞായറാഴ്\u200cച'), isTrue);
    expect([isDateLine('28 നവം'), isDateLine('28 നവം 2025'), isDateLine(shortDate(DateTime(2025, 1, 5), DateTime(2026, 1, 1)))], [true, true, true]);
    expect(isDateLine('2026 നവംബർ 28, ശനിയാഴ്ച, കോഴിക്കോട്'), isFalse);
    expect(isDateLine('28 നവം രാവിലെ'), isFalse);
    expect(isDateLine('28 നവംബറിൽ'), isFalse);
    expect(isDateLine('ശനിയാഴ്ച'), isFalse);
    expect(isDateLine('28 November 2026, Saturday'), isFalse);
    final c = day.toUtc();
    Json dl(String t) => _doc([_sb('title'), _sb('dateline', t), {'type': 'paragraph'}]);
    bool keep(Json content) => keepOnClose(title: journalTitle(day), kind: DocKind.diary, content: content, createdAt: c);
    expect(keep(dl(todayLine(DateTime(2026, 11, 27)))), isFalse, reason: 'date line changed to another date only');
    expect(keep(dl('28 നവം')), isFalse);
    expect(keep(dl('2026 നവംബർ 28, ശനിയാഴ്\u200cച')), isFalse, reason: 'old ICU date only');
    expect(keep(dl('')), isFalse);
    expect(
      keepOnClose(title: 'പുതിയ ചെറുകഥ', kind: DocKind.story, content: _doc([_sb('title'), _sb('author', 'ഫാത്തിമ'), {'type': 'paragraph'}])),
      isFalse,
      reason: "a story's author line is still not writing",
    );
    expect(journalPreview('', c, ['${todayLine(day)}, കോഴിക്കോട്', 'ബസ് വൈകി.']), (heading: '${todayLine(day)}, കോഴിക്കോട്', body: 'ബസ് വൈകി.'));
  });

  test('Word: control characters a paste can bring never reach document.xml', () {
    final xml = _documentXml(workDocx(
      title: 'വരി',
      kind: DocKind.diary,
      settings: const {},
      content: _doc([_p('വരി\u000bഒന്ന്'), _p('ഫോം\u000cഫീഡ്'), _p('NUL\u0000 \u0001 \ufffe')]),
    ));
    expect(xml, contains('ഒന്ന്'));
    expect(RegExp(r'[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]').hasMatch(xml), isFalse, reason: 'Word refuses a file with these');
  });
}
