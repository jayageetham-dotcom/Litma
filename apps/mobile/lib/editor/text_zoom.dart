import 'package:flutter/widgets.dart';

/// How big the writing shows on screen. The work's own font size (12 pt) is the printed size and
/// never changes; phones show it a little smaller with slightly closer lines (owner, 5 Dec 2026:
/// "a little big", "don't make it too tight"), and a pinch in the editor zooms it for this device.
const phoneTextScale = 15 / 16; // 12 pt shows as 15 px instead of 16
const phoneLineScale = 0.92; // line height 1.75 shows as about 1.6
const minEditorZoom = 0.7, maxEditorZoom = 1.8;

/// The pinch zoom, kept per device.
const editorZoomKey = 'litma:editor-zoom';

bool _phone(BuildContext context) => MediaQuery.sizeOf(context).width < 760;

/// Text size on screen relative to the printed size: the phone's size times the writer's zoom.
double screenTextScale(BuildContext context, double zoom) => (_phone(context) ? phoneTextScale : 1.0) * zoom;

/// Line height on screen relative to the work's own.
double screenLineScale(BuildContext context) => _phone(context) ? phoneLineScale : 1.0;

/// A zoom from a pinch: kept inside the limits, and close to 100% it settles on 100%.
double clampZoom(double z) {
  final c = z.clamp(minEditorZoom, maxEditorZoom).toDouble();
  return (c - 1).abs() < 0.04 ? 1.0 : c;
}
