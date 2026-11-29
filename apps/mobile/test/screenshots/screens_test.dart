// Design previews: renders every screen with real fonts to PNG files, light and dark.
// Not a pass/fail test (fonts render a little differently on each computer). Run:
//   SCREENSHOTS=1 flutter test test/screenshots --update-goldens
// The pictures land in test/screenshots/out/.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:litma/app/app.dart';
import 'package:litma/app/providers.dart';
import 'package:litma/core/config.dart';
import 'package:litma/data/auth.dart';
import 'package:litma/data/fake.dart';
import 'package:litma/data/forms.dart';
import 'package:litma/data/local_db.dart';
import 'package:litma/data/offline.dart';
import 'package:litma/data/store.dart';
import 'package:litma/editor/document.dart';
import 'package:litma/editor/editor_screen.dart';
import 'package:litma/editor/journal_export.dart' show JournalExportSheet;
import 'package:litma/features/desk/journals_view.dart' show JournalsSkeleton;
import 'package:litma/features/auth/auth_screen.dart';
import 'package:litma/features/auth/welcome_screen.dart';
import 'package:litma/features/desk/desk_screen.dart';
import 'package:litma/features/desk/type_picker.dart';
import 'package:litma/features/reader/reader_screen.dart';
import 'package:litma/features/settings/settings_screen.dart';
import 'package:litma/features/profile/profile_screen.dart';
import 'package:litma/features/profile/edit_profile_screen.dart';
import 'package:litma/features/books/book_screen.dart';
import 'package:litma/data/models.dart' show Book, Profile;
import 'package:litma/features/books/cover.dart';
import 'package:litma/features/books/cover_designer.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:litma/data/dictionary.dart';
import 'package:litma/app/home_shell.dart';
import 'package:litma/features/dictionary/dictionary_screen.dart';
import 'package:litma/features/story/story_world_screen.dart';

import 'sample_works.dart';

Dictionary fakeDictionary(OfflineLayer o) => Dictionary(o, client: MockClient((req) async {
      const shards = {
        'index': {'version': 't', 'format': 2, 'enSplit': [], 'mlSplit': [], 'counts': {}, 'sources': []},
        'ml/d2e': {
          'മഴ': {
            'd': {'നാ.': ['വർഷം, ആകാശത്തുനിന്നു വീഴുന്ന ജലം', 'മഴക്കാലം'], 'പ്ര.': ['മഴ പെയ്യുക']},
            'e': ['rain', 'rainfall', 'shower'],
            'r': [['rain', 0, 0]]
          }
        },
        'en/r': {
          'rain': {'h': 'rain', 's': [{'p': 'n', 'en': [['rainfall', 'shower', 'downpour']], 'ml': [['മഴ', 'വർഷം', 'വൃഷ്ടി', 'പെയ്ത്ത്', 'മാരി', 'വർഷണം']]}]}
        },
      };
      final path = req.url.path.replaceFirst('/dict/', '').replaceFirst('.json', '');
      final s = shards[path];
      return s == null ? http.Response('{}', 404) : http.Response.bytes(utf8.encode(jsonEncode(s)), 200);
    }));

final shots = Platform.environment['SCREENSHOTS'] == '1';

Future<void> loadFonts() async {
  final pubspec = File('pubspec.yaml').readAsStringSync();
  final fam = RegExp(r'- family: (\w+)\n\s+fonts:\n((?:\s+- asset: .+\n(?:\s+weight: \d+\n)?)+)');
  for (final m in fam.allMatches(pubspec)) {
    final loader = FontLoader(m[1]!);
    for (final a in RegExp(r'asset: (.+)').allMatches(m[2]!)) {
      loader.addFont(Future.value(ByteData.sublistView(File(a[1]!.trim()).readAsBytesSync())));
    }
    await loader.load();
  }
  final home = Platform.environment['HOME'];
  final lucide = Directory('$home/.pub-cache/hosted/pub.dev').listSync().whereType<Directory>().firstWhere((d) => d.path.contains('lucide_icons_flutter'));
  for (final name in ['packages/lucide_icons_flutter/Lucide', 'Lucide', 'packages/lucide_icons_flutter/Lucide400', 'Lucide400']) {
    final file = name.endsWith('400') ? '${lucide.path}/assets/build_font/LucideVariable-w400.ttf' : '${lucide.path}/assets/lucide.ttf';
    await (FontLoader(name)..addFont(Future.value(ByteData.sublistView(File(file).readAsBytesSync())))).load();
  }
  final flutterRoot = Platform.environment['FLUTTER_ROOT'] ?? '/opt/flutter-sdk/flutter';
  final icons = File('$flutterRoot/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
  if (icons.existsSync()) await (FontLoader('MaterialIcons')..addFont(Future.value(ByteData.sublistView(icons.readAsBytesSync())))).load();
}

Future<Services> services({bool signedIn = true, bool withWorks = true, bool offline = false, String? locale}) async {
  SharedPreferences.setMockInitialValues({'litma:locale': ?locale});
  final prefs = await SharedPreferences.getInstance();
  final messages = <String, Map<String, dynamic>>{};
  for (final code in ['en', 'ml']) {
    messages[code] = (await _json('assets/i18n/$code.json'));
  }
  final backend = FakeBackend(tables: withWorks ? sampleTables() : {'profiles': [sampleProfile]});
  backend.online = !offline;
  final auth = FakeAuth(signedIn ? const Writer(id: 'writer-1', email: 'aamina@example.com') : null);
  final o = OfflineLayer(db: MemoryDb(), backend: backend, uid: () => auth.writer?.id);
  return Services(auth: auth, offline: o, store: Store(o), prefs: prefs, messages: messages, transliterator: _NoNetTransliterator(), dictionary: fakeDictionary(o));
}

class _NoNetTransliterator extends Transliterator {
  @override
  Future<List<String>> candidates(String word, {int num = Transliterator.maxCandidates}) async => [...offline(word), '${offline(word).first}ം'];
}

Future<Map<String, dynamic>> _json(String path) async => (jsonDecode(File(path).readAsStringSync()) as Map).cast<String, dynamic>();

Future<void> shoot(WidgetTester tester, String name, Widget app, {Size size = const Size(390, 844), double ratio = 3, Brightness brightness = Brightness.light, Future<void> Function(WidgetTester)? then}) async {
  tester.view.physicalSize = size * ratio;
  tester.view.devicePixelRatio = ratio;
  tester.platformDispatcher.platformBrightnessTestValue = brightness;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
  await tester.pumpWidget(app);
  // let entrance animations, loads and fonts settle (no pumpAndSettle: loaders repeat)
  for (var i = 0; i < 30; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (then != null) await then(tester);
  await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
  await expectLater(find.byType(MaterialApp).first, matchesGoldenFile('out/$name.png'));
}

Widget app(Services s, {Widget? home}) => ProviderScope(overrides: [
      servicesProvider.overrideWithValue(s),
      // the asset loads through real async I/O, which tests don't run inside frames: read it here
      nattarivuProvider.overrideWith((ref) async => parseNattarivu(File('assets/data/nattarivu.json').readAsStringSync())),
    ], child: LitmaApp(home: home));

Future<void> settle(WidgetTester t, [int frames = 20]) async {
  for (var i = 0; i < frames; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  setUpAll(() async {
    PackageInfo.setMockInitialValues(appName: 'Litma', packageName: 'in.getlitma.litma', version: '0.7.9', buildNumber: '1', buildSignature: '');
    if (shots) await loadFonts();
  });

  group('screens', skip: !shots, () {
    testWidgets('welcome', (t) async => shoot(t, 'welcome', app(await t.runAsync(() => services(signedIn: false)) as Services, home: const WelcomeScreen())));
    testWidgets('sign up', (t) async => shoot(t, 'auth-signup', app(await t.runAsync(() => services(signedIn: false)) as Services, home: const AuthScreen(signUp: true))));
    testWidgets('sign in', (t) async => shoot(t, 'auth-signin', app(await t.runAsync(() => services(signedIn: false)) as Services, home: const AuthScreen(signUp: false))));

    for (final b in Brightness.values) {
      testWidgets('desk ${b.name}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'desk-${b.name}', app(s, home: const DeskScreen()), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
        });
      });
    }
    testWidgets('desk empty', (t) async {
      final s = await t.runAsync(() => services(withWorks: false)) as Services;
      await shoot(t, 'desk-empty', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('desk offline', (t) async {
      final s = await t.runAsync(() async {
        final s = await services();
        await s.store.listDocs(); // keep the copy on the phone
        (s.offline.backend as FakeBackend).online = false;
        await s.store.updateDoc('w-novel', {'title': 'പുഴ പറഞ്ഞ കഥ'});
        return s;
      }) as Services;
      await shoot(t, 'desk-offline', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('type picker', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'type-picker', app(s, home: const _PickerHost()), then: (t) async {
        await t.tap(find.text('open'));
        await settle(t, 25);
      });
    });

    for (final (id, name) in [('w-novel', 'novel'), ('w-screenplay', 'screenplay'), ('w-poem', 'poem'), ('w-drama', 'drama')]) {
      for (final b in name == 'novel' ? Brightness.values : [Brightness.light]) {
        testWidgets('editor $name ${b.name}', (t) async {
          final s = await t.runAsync(() => services()) as Services;
          await shoot(t, 'editor-$name-${b.name}', app(s, home: EditorScreen(docId: id)), brightness: b, then: (t) async {
            await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
            await settle(t);
          });
        });
      }
    }
    testWidgets('editor typing (keyboard bar + suggestions)', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'editor-typing', app(s, home: const EditorScreen(docId: 'w-story')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        final last = find.byType(TextField).last;
        await t.tap(last);
        t.view.viewInsets = const FakeViewPadding(bottom: 300 * 3);
        await settle(t, 5);
        await t.enterText(last, '${(t.widget<TextField>(last).controller!.text)} nammude');
        await settle(t, 10);
      });
    });
    testWidgets('new novel (prompts)', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final doc = await t.runAsync(() => s.store.createDoc(DocKind.novel));
      await shoot(t, 'editor-new-novel', app(s, home: EditorScreen(docId: doc!.id, initial: doc)));
    });
    testWidgets('reader', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final d = await t.runAsync(() => s.store.getDoc('w-novel'));
      await shoot(t, 'reader', app(s, home: ReaderScreen(title: d!.title, kind: d.kind, settings: d.settings, document: EditorDocument.fromJson(d.content))));
    });
    for (final b in Brightness.values) {
      testWidgets('settings ${b.name}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'settings-${b.name}', app(s, home: const SettingsScreen()), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
          await settle(t);
        });
      });
    }
    for (final b in Brightness.values) {
      testWidgets('profile ${b.name}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'profile-${b.name}', app(s, home: const ProfileScreen()), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
          await settle(t);
        });
      });
    }
    testWidgets('edit profile', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final p = await t.runAsync(() => s.store.getProfile('writer-1', email: 'aamina@example.com'));
      await shoot(t, 'profile-edit', app(s, home: EditProfileScreen(profile: p as Profile)));
    });
    testWidgets('books tab', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'desk-books', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        await t.tap(find.text('Books').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('book', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'book', app(s, home: const BookScreen(bookId: 'b-1')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
      });
    });
    testWidgets('home tabs', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'home', app(s, home: const HomeShell()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('dictionary lookup', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'dictionary', app(s, home: const DictionaryScreen(initialWord: 'മഴ')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 400)));
        await settle(t, 30);
      });
    });
    testWidgets('nattarivu', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'nattarivu', app(s, home: const DictionaryScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.tap(find.text('നാട്ടറിവ്').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t, 25);
      });
    });
    testWidgets('story world', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'story-world', app(s, home: StoryWorldScreen(docId: 'w-novel', kind: DocKind.novel, settings: const {}, onSettings: (_) {})), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
      });
    });
    testWidgets('plot board', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'story-board', app(s, home: StoryWorldScreen(docId: 'w-novel', kind: DocKind.novel, settings: const {}, onSettings: (_) {})), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.ensureVisible(find.text('കഥാഘടന').first);
        await settle(t, 4);
        await t.tap(find.text('കഥാഘടന').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    // Journals (designer review): the tab at 390 (English, light) and 320 (Malayalam, dark), a
    // journal in the editor with ‹ ›, the latest journal (› disabled), the export sheet, the empty tab
    for (final (width, b, locale) in [(390.0, Brightness.light, 'en'), (320.0, Brightness.dark, 'ml')]) {
      final tag = '${width.toInt()}-${b.name}';
      final journalsTab = locale == 'ml' ? 'ജേണലുകൾ' : 'Journals';
      testWidgets('journals tab $tag', (t) async {
        final s = await t.runAsync(() => services(locale: locale)) as Services;
        await shoot(t, 'desk-journals-$tag', app(s, home: const DeskScreen()), size: Size(width, 844), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
          await t.tap(find.text(journalsTab).last);
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
        });
      });
      for (final (id, name) in [('j-2', 'journal'), ('j-1', 'journal-latest'), ('w-diary', 'journal-first')]) {
        testWidgets('editor $name $tag', (t) async {
          final s = await t.runAsync(() => services(locale: locale)) as Services;
          await shoot(t, 'editor-$name-$tag', app(s, home: EditorScreen(docId: id)), size: Size(width, 844), brightness: b, then: (t) async {
            await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
            await settle(t);
          });
        });
      }
      testWidgets('journal export $tag', (t) async {
        final s = await t.runAsync(() => services(locale: locale)) as Services;
        await shoot(t, 'export-journal-$tag', app(s, home: const DeskScreen()), size: Size(width, 844), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
          await t.tap(find.text(journalsTab).last);
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
          await t.tap(find.byIcon(LucideIcons.download).first);
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
        });
      });
    }
    testWidgets('journal export from a journal (This journal) 320-dark', (t) async {
      final s = await t.runAsync(() => services(locale: 'ml')) as Services;
      await shoot(t, 'export-journal-this-320-dark', app(s, home: const EditorScreen(docId: 'j-1')), size: const Size(320, 844), brightness: Brightness.dark, then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.tap(find.byIcon(LucideIcons.ellipsisVertical));
        await settle(t, 8);
        await t.tap(find.text('എക്സ്പോർട്ട്').last);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('journal export, none in range 390-light', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final list = await t.runAsync(() => s.store.listDocs()) ?? const [];
      final sheet = Scaffold(
        body: Align(
          alignment: Alignment.bottomCenter,
          child: Builder(
            builder: (context) => Material(
              color: Theme.of(context).colorScheme.surface,
              child: JournalExportSheet(journals: list, from: DateTime(2025, 1, 1), to: DateTime(2025, 1, 31)),
            ),
          ),
        ),
      );
      await shoot(t, 'export-journal-none-390-light', app(s, home: sheet), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('journal export, working 320-dark', (t) async {
      final s = await t.runAsync(() => services(locale: 'ml')) as Services;
      final list = await t.runAsync(() => s.store.listDocs()) ?? const [];
      final sheet = Scaffold(
        body: Align(
          alignment: Alignment.bottomCenter,
          child: Builder(
            builder: (context) => Material(
              color: Theme.of(context).colorScheme.surface,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 640),
                child: JournalExportSheet(journals: list, working: (4, 6)),
              ),
            ),
          ),
        ),
      );
      await shoot(t, 'export-journal-working-320-dark', app(s, home: sheet), size: const Size(320, 844), brightness: Brightness.dark, then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('journals loading', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'desk-journals-loading', app(s, home: const Scaffold(body: SafeArea(child: SingleChildScrollView(padding: EdgeInsets.all(16), child: JournalsSkeleton())))));
    });
    // phone audit (29 Nov): desk tabs with the bin icon (Trash chosen), a play's speaker column, 320/360 Malayalam
    testWidgets('desk trash 320-dark ml', (t) async {
      final s = await t.runAsync(() => services(locale: 'ml')) as Services;
      await shoot(t, 'desk-trash-320-dark', app(s, home: const DeskScreen()), size: const Size(320, 844), brightness: Brightness.dark, then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        await t.tap(find.byIcon(LucideIcons.trash2).first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('editor drama 360 ml', (t) async {
      final s = await t.runAsync(() => services(locale: 'ml')) as Services;
      await shoot(t, 'editor-drama-360-ml', app(s, home: const EditorScreen(docId: 'w-drama')), size: const Size(360, 800), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('settings 320 ml', (t) async {
      final s = await t.runAsync(() => services(locale: 'ml')) as Services;
      await shoot(t, 'settings-320-ml', app(s, home: const SettingsScreen()), size: const Size(320, 844));
    });
    testWidgets('type picker 320', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'type-picker-320', app(s, home: const _PickerHost()), size: const Size(320, 700), then: (t) async {
        await t.tap(find.text('open'));
        await settle(t, 25);
      });
    });
    testWidgets('desk offline 320 ml', (t) async {
      final s = await t.runAsync(() async {
        final s = await services(locale: 'ml');
        await s.store.listDocs(); // keep the copy on the phone
        (s.offline.backend as FakeBackend).online = false;
        await s.store.updateDoc('w-novel', {'title': 'പുഴ പറഞ്ഞ കഥ'});
        return s;
      }) as Services;
      await shoot(t, 'desk-offline-320-ml', app(s, home: const DeskScreen()), size: const Size(320, 844), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
      });
    });
    testWidgets('journals empty', (t) async {
      final s = await t.runAsync(() => services(withWorks: false)) as Services;
      await shoot(t, 'desk-journals-empty', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        await t.tap(find.text('Journals').last);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    for (final sheet in ['tools', 'ai', 'share']) {
      testWidgets('editor $sheet sheet', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'sheet-$sheet', app(s, home: const EditorScreen(docId: 'w-novel')), then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
          await t.tap(find.byTooltip('Tools'));
          await settle(t, 8);
          if (sheet == 'ai') await t.tap(find.text('AI companion'));
          if (sheet == 'share') await t.tap(find.text('Share & export'));
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
        });
      });
    }
    testWidgets('desk empty', (t) async {
      final s = await t.runAsync(() => services(withWorks: false)) as Services;
      await shoot(t, 'desk-empty', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('desk offline', (t) async {
      final s = await t.runAsync(() async {
        final s = await services();
        await s.store.listDocs(); // keep the copy on the phone
        (s.offline.backend as FakeBackend).online = false;
        await s.store.updateDoc('w-novel', {'title': 'പുഴ പറഞ്ഞ കഥ'});
        return s;
      }) as Services;
      await shoot(t, 'desk-offline', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('type picker', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'type-picker', app(s, home: const _PickerHost()), then: (t) async {
        await t.tap(find.text('open'));
        await settle(t, 25);
      });
    });

    for (final (id, name) in [('w-novel', 'novel'), ('w-screenplay', 'screenplay'), ('w-poem', 'poem'), ('w-drama', 'drama')]) {
      for (final b in name == 'novel' ? Brightness.values : [Brightness.light]) {
        testWidgets('editor $name ${b.name}', (t) async {
          final s = await t.runAsync(() => services()) as Services;
          await shoot(t, 'editor-$name-${b.name}', app(s, home: EditorScreen(docId: id)), brightness: b, then: (t) async {
            await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
            await settle(t);
          });
        });
      }
    }
    testWidgets('editor typing (keyboard bar + suggestions)', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'editor-typing', app(s, home: const EditorScreen(docId: 'w-story')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        final last = find.byType(TextField).last;
        await t.tap(last);
        t.view.viewInsets = const FakeViewPadding(bottom: 300 * 3);
        await settle(t, 5);
        await t.enterText(last, '${(t.widget<TextField>(last).controller!.text)} nammude');
        await settle(t, 10);
      });
    });
    testWidgets('new novel (prompts)', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final doc = await t.runAsync(() => s.store.createDoc(DocKind.novel));
      await shoot(t, 'editor-new-novel', app(s, home: EditorScreen(docId: doc!.id, initial: doc)));
    });
    testWidgets('reader', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final d = await t.runAsync(() => s.store.getDoc('w-novel'));
      await shoot(t, 'reader', app(s, home: ReaderScreen(title: d!.title, kind: d.kind, settings: d.settings, document: EditorDocument.fromJson(d.content))));
    });
    for (final b in Brightness.values) {
      testWidgets('settings ${b.name}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'settings-${b.name}', app(s, home: const SettingsScreen()), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
          await settle(t);
        });
      });
    }
    for (final b in Brightness.values) {
      testWidgets('profile ${b.name}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'profile-${b.name}', app(s, home: const ProfileScreen()), brightness: b, then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
          await settle(t);
        });
      });
    }
    testWidgets('edit profile', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final p = await t.runAsync(() => s.store.getProfile('writer-1', email: 'aamina@example.com'));
      await shoot(t, 'profile-edit', app(s, home: EditProfileScreen(profile: p as Profile)));
    });
    testWidgets('books tab', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'desk-books', app(s, home: const DeskScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
        await t.tap(find.text('Books').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('book', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'book', app(s, home: const BookScreen(bookId: 'b-1')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
      });
    });
    testWidgets('home tabs', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'home', app(s, home: const HomeShell()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('dictionary lookup', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'dictionary', app(s, home: const DictionaryScreen(initialWord: 'മഴ')), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 400)));
        await settle(t, 30);
      });
    });
    testWidgets('nattarivu', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'nattarivu', app(s, home: const DictionaryScreen()), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.tap(find.text('നാട്ടറിവ്').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t, 25);
      });
    });
    testWidgets('story world', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'story-world', app(s, home: StoryWorldScreen(docId: 'w-novel', kind: DocKind.novel, settings: const {}, onSettings: (_) {})), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
      });
    });
    testWidgets('plot board', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'story-board', app(s, home: StoryWorldScreen(docId: 'w-novel', kind: DocKind.novel, settings: const {}, onSettings: (_) {})), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.ensureVisible(find.text('കഥാഘടന').first);
        await settle(t, 4);
        await t.tap(find.text('കഥാഘടന').first);
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    for (final sheet in ['tools', 'ai', 'share']) {
      testWidgets('editor $sheet sheet', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'sheet-$sheet', app(s, home: const EditorScreen(docId: 'w-novel')), then: (t) async {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
          await t.tap(find.byTooltip('Tools'));
          await settle(t, 8);
          if (sheet == 'ai') await t.tap(find.text('AI companion'));
          if (sheet == 'share') await t.tap(find.text('Share & export'));
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
          await settle(t);
        });
      });
    }
    testWidgets('desk tablet', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'desk-tablet', app(s, home: const DeskScreen()), size: const Size(1024, 768), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    testWidgets('editor tablet', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'editor-tablet', app(s, home: const EditorScreen(docId: 'w-novel')), size: const Size(1024, 768), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
        await settle(t);
      });
    });
    // ── books: cover designer, details, every preset ──
    Future<Book> sampledBook(Services s) async {
      final b = await s.store.getBook('b-1');
      return Book({...b!.row, ...?bookSamples(b.row)});
    }

    Future<void> loadCoverArt(WidgetTester t) async {
      final context = t.element(find.byType(Scaffold).first);
      await t.runAsync(() async {
        for (final id in coverArt.keys) {
          await precacheImage(coverArtImage(id), context);
        }
      });
      await settle(t, 5);
    }

    for (final dark in [false, true]) {
      testWidgets('cover designer${dark ? ' dark' : ''}', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        final book = await t.runAsync(() => sampledBook(s)) as Book;
        await shoot(t, 'cover-designer${dark ? '-dark' : ''}', app(s, home: CoverDesignerScreen(book: book, onCover: (_) {})), brightness: dark ? Brightness.dark : Brightness.light, then: loadCoverArt);
      });
    }
    testWidgets('cover designer back', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final book = await t.runAsync(() => sampledBook(s)) as Book;
      await shoot(t, 'cover-designer-back', app(s, home: CoverDesignerScreen(book: book, onCover: (_) {}, back: true)), then: loadCoverArt);
    });
    testWidgets('cover designer tools', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final book = await t.runAsync(() => sampledBook(s)) as Book;
      await shoot(t, 'cover-designer-tools', app(s, home: CoverDesignerScreen(book: book, onCover: (_) {})), size: const Size(390, 2200), then: loadCoverArt);
    });
    testWidgets('book details', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'book-details', app(s, home: const BookScreen(bookId: 'b-1')), size: const Size(390, 1500), then: (t) async {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
        await settle(t);
        await t.tap(find.text('Book details'));
        await settle(t);
      });
    });
    testWidgets('cover presets', (t) async {
      // every preset, front and back, at a readable size (compare with the web's covers)
      final s = await t.runAsync(() => services()) as Services;
      final book = await t.runAsync(() => sampledBook(s)) as Book;
      Widget one(String id, bool back) => Padding(
            padding: const EdgeInsets.all(8),
            child: CoverView(title: book.title, subtitle: book.subtitle, author: book.author, settings: book.settings, back: back, width: 230, cover: {...book.cover, ...presetPatch(id), 'badge': true, 'publisherMark': true}),
          );
      await shoot(
        t,
        'cover-presets',
        app(s, home: Scaffold(body: SingleChildScrollView(child: Wrap(children: [for (final id in coverPresets.keys) ...[one(id, false), one(id, true)]])))),
        size: const Size(1000, 2050),
        then: loadCoverArt,
      );
    });

    // ── iPad 13" for the App Store (1032 x 1376 points at 2x = 2064 x 2752 pixels) ──
    const ipad = Size(1032, 1376);
    Future<void> loaded(WidgetTester t, [int ms = 300]) async {
      await t.runAsync(() => Future<void>.delayed(Duration(milliseconds: ms)));
      await settle(t, 25);
    }

    testWidgets('ipad desk', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'ipad-01-desk', app(s, home: const DeskScreen()), size: ipad, ratio: 2, then: loaded);
    });
    testWidgets('ipad editor typing', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'ipad-02-editor-typing', app(s, home: const EditorScreen(docId: 'w-story')), size: ipad, ratio: 2, then: (t) async {
        await loaded(t, 200);
        final last = find.byType(TextField).last;
        await t.tap(last);
        t.view.viewInsets = const FakeViewPadding(bottom: 400 * 2);
        await settle(t, 5);
        await t.enterText(last, '${(t.widget<TextField>(last).controller!.text)} nammude');
        await settle(t, 10);
      });
    });
    for (final (id, name) in [('w-novel', '03-editor-novel'), ('w-poem', '04-editor-poem')]) {
      testWidgets('ipad $name', (t) async {
        final s = await t.runAsync(() => services()) as Services;
        await shoot(t, 'ipad-$name', app(s, home: EditorScreen(docId: id)), size: ipad, ratio: 2, then: (t) => loaded(t, 200));
      });
    }
    testWidgets('ipad dictionary', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'ipad-05-dictionary', app(s, home: const DictionaryScreen(initialWord: 'മഴ')), size: ipad, ratio: 2, then: (t) => loaded(t, 400));
    });
    testWidgets('ipad nattarivu', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'ipad-06-nattarivu', app(s, home: const DictionaryScreen()), size: ipad, ratio: 2, then: (t) async {
        await loaded(t);
        await t.tap(find.text('നാട്ടറിവ്').first);
        await loaded(t);
      });
    });
    testWidgets('ipad story world', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      await shoot(t, 'ipad-07-story-world', app(s, home: StoryWorldScreen(docId: 'w-novel', kind: DocKind.novel, settings: const {}, onSettings: (_) {})), size: ipad, ratio: 2, then: loaded);
    });
    testWidgets('ipad cover designer', (t) async {
      final s = await t.runAsync(() => services()) as Services;
      final book = await t.runAsync(() => sampledBook(s)) as Book;
      await shoot(t, 'ipad-08-cover-designer', app(s, home: CoverDesignerScreen(book: book, onCover: (_) {})), size: ipad, ratio: 2, then: loadCoverArt);
    });
  });
}

class _PickerHost extends ConsumerWidget {
  const _PickerHost();
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(body: Center(child: TextButton(onPressed: () => showTypePicker(context, ref), child: const Text('open'))));
}
