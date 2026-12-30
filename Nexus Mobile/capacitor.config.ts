import type { CapacitorConfig } from '@capacitor/cli';

// Release builds stay non-debuggable; local Android debugging is explicit opt-in.
const enableDevelopmentWebViewDebugging =
  process.env.NEXUS_MOBILE_BUILD === 'development'
  && process.env.NEXUS_MOBILE_WEBVIEW_DEBUGGING === 'true';

const cloudBeta = process.env.NEXUS_MOBILE_BUILD === 'cloud-beta';
const deviceTarget = process.env.NEXUS_IOS_TARGET;
if (deviceTarget !== undefined && (!cloudBeta || !/^\.nexus-iphone-[a-f0-9]{16}$/.test(deviceTarget))) {
  throw new Error('Invalid iOS debug target');
}
const config: CapacitorConfig = {
  ...(cloudBeta ? { loggingBehavior: 'none' as const } : {}),
  appId: deviceTarget ? 'com.youngjibbit95.nexus.clouddaily' : 'com.youngjibbit95.nexus',
  appName: deviceTarget ? 'Nexus Daily' : 'Nexus',
  webDir: deviceTarget ? deviceTarget + '/web' : 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: deviceTarget ? 'capacitor' : 'https',
    allowNavigation: cloudBeta ? [] : ['fonts.googleapis.com', 'fonts.gstatic.com'],
  },
  plugins: {
    StatusBar: {
      style: 'dark',
      backgroundColor: '#0a0a14',
      overlaysWebView: false,
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      launchShowDuration: 1000,
      backgroundColor: '#0a0a14',
      showSpinner: false,
    },
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: enableDevelopmentWebViewDebugging,
  },
  ios: {
    // Native personal chat messages must not appear in WebView bridge logs.
    loggingBehavior: 'none',
    ...(deviceTarget ? { path: deviceTarget } : {}),
    // The page lays out the notch and home indicator with env(safe-area-inset-*).
    contentInset: 'never',
    backgroundColor: '#10131d',
    allowsLinkPreview: false,
  },
};

export default config;
