import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:litma/core/theme.dart';
import 'package:litma/widgets/swipe_reveal.dart';

/// A swipe on a desk card, a book part or a saved word only shows the trash button;
/// nothing is removed until the button is tapped (owner, Dec 2026).

Future<void> pump(WidgetTester t, {required VoidCallback onAction, VoidCallback? onTap}) async {
  await t.pumpWidget(MaterialApp(
    theme: litmaTheme(Brightness.light),
    home: Scaffold(
      body: Center(
        child: SizedBox(
          width: 360,
          height: 120,
          child: SwipeReveal(
            label: 'Move to trash',
            onAction: onAction,
            child: GestureDetector(
              onTap: onTap,
              child: Container(key: const Key('row'), color: Colors.white, alignment: Alignment.center, child: const Text('A work')),
            ),
          ),
        ),
      ),
    ),
  ));
}

void main() {
  testWidgets('a long swipe opens the row and removes nothing', (t) async {
    var acted = 0;
    await pump(t, onAction: () => acted++);
    await t.drag(find.byKey(const Key('row')), const Offset(-340, 0));
    await t.pumpAndSettle();
    expect(acted, 0);
    expect(find.byTooltip('Move to trash'), findsOneWidget);
    // the row stays on screen, moved aside by the button's width
    final dx = t.getTopLeft(find.byKey(const Key('row'))).dx - t.getTopLeft(find.byType(SwipeReveal)).dx;
    expect(dx, closeTo(-SwipeReveal.actionWidth, 1));
  });

  testWidgets('tapping the trash button acts once and closes the row', (t) async {
    var acted = 0;
    await pump(t, onAction: () => acted++);
    await t.drag(find.byKey(const Key('row')), const Offset(-200, 0));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Move to trash'));
    await t.pumpAndSettle();
    expect(acted, 1);
    expect(find.byTooltip('Move to trash'), findsNothing);
  });

  testWidgets('a short swipe springs back; a tap on an open row closes it instead of opening', (t) async {
    var acted = 0, opened = 0;
    await pump(t, onAction: () => acted++, onTap: () => opened++);
    await t.timedDrag(find.byKey(const Key('row')), const Offset(-20, 0), const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    expect(find.byTooltip('Move to trash'), findsNothing);

    await t.drag(find.byKey(const Key('row')), const Offset(-200, 0));
    await t.pumpAndSettle();
    await t.tapAt(t.getCenter(find.byType(SwipeReveal)) - const Offset(100, 0));
    await t.pumpAndSettle();
    expect(opened, 0);
    expect(acted, 0);
    expect(find.byTooltip('Move to trash'), findsNothing);

    await t.tap(find.byKey(const Key('row')));
    expect(opened, 1);
  });
}
