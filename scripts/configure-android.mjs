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

// 3. Configure Material Dark launch background (#111110), adaptive icon background (#191816), and status/nav bar colors
const valuesDir = path.join(androidDir, 'app/src/main/res/values');
fs.mkdirSync(valuesDir, {recursive: true});

fs.writeFileSync(
  path.join(valuesDir, 'colors.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#111110</color>
    <color name="colorPrimaryDark">#111110</color>
    <color name="colorAccent">#FFD580</color>
    <color name="splashBackground">#111110</color>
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

fs.writeFileSync(
  path.join(valuesDir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.DayNight.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">@color/splashBackground</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@color/splashBackground</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
    </style>
</resources>
`,
  'utf8'
);
console.log('Applied Material Dark (#111110) Android theme & adaptive icon background');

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
