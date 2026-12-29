import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidDir = path.join(root, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Ensure minSdkVersion is at least 26 (Android 8.0+)
const variablesGradle = path.join(androidDir, 'variables.gradle');
if (fs.existsSync(variablesGradle)) {
  let content = fs.readFileSync(variablesGradle, 'utf8');
  content = content.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 26');
  fs.writeFileSync(variablesGradle, content, 'utf8');
  console.log('Verified minSdkVersion = 26 in android/variables.gradle');
}

// 2. Ensure AndroidManifest.xml declares clean P2P network permissions
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const requiredPermissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.ACCESS_WIFI_STATE',
    'android.permission.CHANGE_WIFI_MULTICAST_STATE',
  ];

  for (const perm of requiredPermissions) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace(
        '</manifest>',
        `    <uses-permission android:name="${perm}" />\n</manifest>`
      );
    }
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Verified AndroidManifest.xml permissions');
}

// 3. Configure Material Dark launch background (#111110), readable dark selection menus, and status/nav bar insets
const valuesDir = path.join(androidDir, 'app/src/main/res/values');
const valuesV35Dir = path.join(androidDir, 'app/src/main/res/values-v35');
fs.mkdirSync(valuesDir, {recursive: true});
fs.mkdirSync(valuesV35Dir, {recursive: true});

fs.writeFileSync(
  path.join(valuesDir, 'colors.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#111110</color>
    <color name="colorPrimaryDark">#111110</color>
    <color name="colorAccent">#FFD580</color>
    <color name="splashBackground">#111110</color>
    <color name="actionModeBg">#282623</color>
    <color name="textPrimaryDark">#F5F2EC</color>
</resources>
`,
  'utf8'
);

fs.writeFileSync(
  path.join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#191816</color>
</resources>
`,
  'utf8'
);

// Always use dark AppCompat theme (NOT DayNight) so long-press Cut/Copy/Paste action menus
// never render black text on a dark background when the phone is in Light system mode.
fs.writeFileSync(
  path.join(valuesDir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:textColorPrimary">@color/textPrimaryDark</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:textColorPrimary">@color/textPrimaryDark</item>
        <item name="actionModeBackground">@color/actionModeBg</item>
        <item name="android:windowBackground">@color/splashBackground</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:fitsSystemWindows">true</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@color/splashBackground</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
`,
  'utf8'
);

// Opt out of forced edge-to-edge overlap on Android 15 (API 35+) so top controls sit below the status bar
fs.writeFileSync(
  path.join(valuesV35Dir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:textColorPrimary">@color/textPrimaryDark</item>
        <item name="actionModeBackground">@color/actionModeBg</item>
        <item name="android:windowBackground">@color/splashBackground</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:fitsSystemWindows">true</item>
        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>
    </style>
</resources>
`,
  'utf8'
);

// Patch MainActivity.java to enforce WindowInsets padding (status bar + cutout + nav bar + keyboard)
// so top UI controls NEVER sit behind the Android status bar or notch on Android 15/16+.
const mainActivityPath = path.join(
  androidDir,
  'app/src/main/java/com/directlink/p2p/MainActivity.java'
);
if (fs.existsSync(mainActivityPath)) {
  fs.writeFileSync(
    mainActivityPath,
    `package com.directlink.p2p;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#111110"));
        getWindow().setNavigationBarColor(Color.parseColor("#111110"));
        WindowInsetsControllerCompat controller =
            new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(Color.parseColor("#111110"));
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }
}
`,
    'utf8'
  );
  console.log('Patched MainActivity.java with systemBars/displayCutout/IME WindowInsets handling');
}
console.log('Applied Material Dark (#111110) Android theme, readable selection menu, and status bar insets');

// 4. Copy generated PWA PNG icons into Android mipmap launcher folders
const icon512 = path.join(root, 'public/pwa-512x512.png');
const icon192 = path.join(root, 'public/pwa-192x192.png');
const iconMaskable = path.join(root, 'public/pwa-maskable-512x512.png');
const resDir = path.join(androidDir, 'app/src/main/res');

if (fs.existsSync(icon512) && fs.existsSync(resDir)) {
  const mipmapDirs = fs
    .readdirSync(resDir)
    .filter((name) => name.startsWith('mipmap-') && !name.includes('anydpi'));

  for (const dir of mipmapDirs) {
    const targetDir = path.join(resDir, dir);
    const src = dir.includes('mdpi') || dir.includes('hdpi') ? icon192 : icon512;
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetDir, 'ic_launcher.png'));
      fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_round.png'));
    }
    if (fs.existsSync(iconMaskable)) {
      fs.copyFileSync(iconMaskable, path.join(targetDir, 'ic_launcher_foreground.png'));
    }
  }
  console.log('Copied app launcher icons into Android mipmap resources');
}
