import 'dart:io' show Platform;

import 'package:facebook_app_events/facebook_app_events.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'analytics.dart';

/// Meta (Facebook, Instagram) app ads: tells Meta when Litma is opened and when a writer signs up,
/// so app install ads can be measured. The website's Meta Pixel is apps/web/src/lib/meta-pixel.ts.
///
/// Off unless the build has a Facebook App ID (`--dart-define=FACEBOOK_APP_ID=…`, from the repo
/// variable FACEBOOK_APP_ID in mobile-release.yml) and the writer shares usage statistics (Settings;
/// same switch as [Analytics]). The SDK does not start on its own (AutoInitEnabled is false on both
/// platforms), automatic events and v19 event metadata (screen titles, the link that opened the app,
/// which can be a sign-in link) are off, and no writing, titles, names or ids are ever sent. iOS
/// shows no tracking prompt: Meta measures iPhone installs with SKAdNetwork and AEM.
abstract final class MetaAds {
  static const appId = String.fromEnvironment('FACEBOOK_APP_ID');

  static FacebookAppEvents? _sdk;
  static SharedPreferences? _prefs;

  static bool get _platform => !kIsWeb && (Platform.isIOS || Platform.isAndroid);
  static bool get _on => _sdk != null && _prefs != null && Analytics.enabledIn(_prefs!);

  /// Once at app start. Starts the SDK only with an App ID, on a phone, with statistics on.
  static Future<void> start(SharedPreferences prefs) async {
    _prefs = prefs;
    if (_sdk != null || appId.isEmpty || !_platform || !Analytics.enabledIn(prefs)) return;
    final sdk = FacebookAppEvents();
    try {
      await sdk.initializeSdk(); // iOS: before every other call
      await sdk.setAutoLogMetaDataEnabled(false);
      if (Platform.isAndroid) await sdk.setAdvertiserIdCollectionEnabled(true);
      await sdk.activateApp(); // the install and app-open events
      _sdk = sdk;
    } catch (e) {
      debugPrint('Meta SDK did not start: $e');
    }
  }

  /// The Settings switch: off stops every later event (and the Android advertising ID); on starts
  /// the SDK if it hasn't started yet.
  static Future<void> setEnabled(SharedPreferences prefs, bool on) async {
    if (!on) {
      if (_sdk != null && Platform.isAndroid) await _sdk!.setAdvertiserIdCollectionEnabled(false).catchError((_) {});
      return;
    }
    if (_sdk == null) return start(prefs);
    if (Platform.isAndroid) await _sdk!.setAdvertiserIdCollectionEnabled(true).catchError((_) {});
  }

  /// A writer created an account (the sign-up method only: password, google, apple).
  static void signedUp(String method) {
    if (!_on) return;
    _sdk!.logCompletedRegistration(registrationMethod: method).catchError((_) {});
  }
}
