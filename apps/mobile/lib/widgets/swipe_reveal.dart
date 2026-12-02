import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../core/motion.dart';
import '../core/theme.dart';

/// A row that slides left to show a delete button behind it, like Mail on iPhone.
///
/// A swipe never deletes on its own (owner, Dec 2026: works went to the trash by accident).
/// It only opens the row; the writer then taps the trash button, which calls [onAction]
/// (the caller asks for confirmation when it needs one). Tapping the row while it is open,
/// swiping it back, or opening another row closes it. Screen readers get [label] as a custom action.
class SwipeReveal extends StatefulWidget {
  const SwipeReveal({
    super.key,
    required this.child,
    required this.label,
    required this.onAction,
    this.icon = LucideIcons.trash2,
    this.radius = 12,
    this.margin = EdgeInsets.zero,
  });

  final Widget child;

  /// What the button does ("Move to trash"); its tooltip and the screen-reader action.
  final String label;
  final VoidCallback onAction;
  final IconData icon;

  /// Corner radius of the red area behind the row, to match the row's own corners.
  final double radius;

  /// Space the row leaves under itself (list padding), kept out of the red area.
  final EdgeInsets margin;

  /// Width of the revealed button area.
  static const double actionWidth = 84;

  /// The row that is open now; opening another closes it.
  static final ValueNotifier<Object?> _open = ValueNotifier<Object?>(null);

  /// Close whichever row is open (for example when the list scrolls or changes tab).
  static void closeAll() => _open.value = null;

  @override
  State<SwipeReveal> createState() => _SwipeRevealState();
}

class _SwipeRevealState extends State<SwipeReveal> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, lowerBound: -1.25, upperBound: 0, value: 0);
  final Object _id = Object();

  bool get _isOpen => _c.value < -0.01;

  @override
  void initState() {
    super.initState();
    SwipeReveal._open.addListener(_otherOpened);
  }

  @override
  void dispose() {
    SwipeReveal._open.removeListener(_otherOpened);
    if (SwipeReveal._open.value == _id) SwipeReveal._open.value = null;
    _c.dispose();
    super.dispose();
  }

  void _otherOpened() {
    if (SwipeReveal._open.value != _id && _isOpen) _settle(open: false);
  }

  void _settle({required bool open}) {
    if (!mounted) return;
    final d = Motion.of(context, Motion.medium);
    _c.animateTo(open ? -1 : 0, duration: d, curve: Motion.emphasizedDecelerate);
    if (open) {
      SwipeReveal._open.value = _id;
    } else if (SwipeReveal._open.value == _id) {
      SwipeReveal._open.value = null;
    }
    setState(() {});
  }

  void _drag(DragUpdateDetails d) {
    final dx = d.primaryDelta ?? 0;
    var v = _c.value + dx / SwipeReveal.actionWidth;
    // past the button the row moves slower, so it feels held
    if (v < -1) v = _c.value + dx / SwipeReveal.actionWidth / 3;
    _c.value = v.clamp(-1.25, 0.0);
  }

  void _end(DragEndDetails d) {
    final vx = d.primaryVelocity ?? 0;
    if (vx < -350) return _settle(open: true);
    if (vx > 350) return _settle(open: false);
    _settle(open: _c.value < -0.5);
  }

  void _act() {
    Haptics.tap();
    _settle(open: false);
    widget.onAction();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    return Semantics(
      customSemanticsActions: {CustomSemanticsAction(label: widget.label): widget.onAction},
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        onHorizontalDragUpdate: _drag,
        onHorizontalDragEnd: _end,
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, child) {
            final t = (-_c.value).clamp(0.0, 1.0);
            return Stack(fit: StackFit.passthrough, children: [
              // the red area and its button, behind the row
              if (_c.value < 0)
                Positioned.fill(
                  child: Padding(
                    padding: widget.margin,
                    child: Container(
                      alignment: Alignment.centerRight,
                      decoration: BoxDecoration(color: c.dangerSoft, borderRadius: BorderRadius.circular(widget.radius)),
                      child: SizedBox(
                        width: SwipeReveal.actionWidth,
                        child: Center(
                          child: Opacity(
                            opacity: t,
                            child: Transform.scale(
                              scale: 0.7 + 0.3 * t,
                              child: Tooltip(
                                message: widget.label,
                                child: Material(
                                  color: c.danger,
                                  shape: const CircleBorder(),
                                  child: InkWell(
                                    customBorder: const CircleBorder(),
                                    onTap: _isOpen ? _act : null,
                                    child: SizedBox(width: 48, height: 48, child: Icon(widget.icon, size: 20, color: c.dangerInk)),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              Transform.translate(offset: Offset(_c.value * SwipeReveal.actionWidth, 0), child: child),
              // while open, a tap on the row closes it instead of opening the work
              if (_isOpen)
                Positioned.fill(
                  right: SwipeReveal.actionWidth,
                  child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: () => _settle(open: false)),
                ),
            ]);
          },
          child: widget.child,
        ),
      ),
    );
  }
}
