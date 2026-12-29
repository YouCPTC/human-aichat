import type {CapacitorConfig} from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.directlink.p2p',
  appName: '直连信使',
  webDir: 'dist',
  server: {
    // Use https://localhost inside Android WebView so WebCrypto (crypto.subtle),
    // WebRTC, IndexedDB, and DeviceOrientation work in a full Secure Context.
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#111110',
    allowMixedContent: false,
    // Keep native Chromium InputConnection enabled so Android IME composition,
    // clipboard paste, text selection menus, and mid-string cursor editing work cleanly.
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
