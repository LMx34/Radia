// Checks how Radia tells devices and browsers apart (src/features/first-run/device.ts), for
// the first-run setup and the in-app browser notice, using real user agents
// from iPhones, iPads, Android phones, chat apps and computers.
// Run it with: npm run test:device

const { platformOf, appleDeviceName, iosBrowserOf, androidBrowserOf, inAppBrowserOf } = await import(
  new URL("../../../src/features/first-run/device.ts", import.meta.url).href
);

let failures = 0;
function expect(label, actual, wanted) {
  const ok = actual === wanted;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n        got    ${actual}\n        wanted ${wanted}`}`);
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko)";
const UA = {
  safari: `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`,
  iphoneChrome: `${IPHONE} CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1`,
  iphoneFirefox: `${IPHONE} FxiOS/141.0 Mobile/15E148 Safari/605.1.15`,
  iphoneEdge: `${IPHONE} EdgiOS/138.0.3351.83 Version/18.0 Mobile/15E148 Safari/604.1`,
  ipadAsMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  oldIpad: "Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1",
  instagram: `${IPHONE} Mobile/22F76 Instagram 385.0.0.33.94 (iPhone15,3; iOS 18_5; en_GB; en-GB; scale=3.00; 1290x2796; 754398254; IABMV/1)`,
  facebook: `${IPHONE} Mobile/22F76 [FBAN/FBIOS;FBAV/519.0.0.40.103;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBLC/en_GB]`,
  messenger: `${IPHONE} Mobile/22F76 [FBAN/MessengerForiOS;FBAV/509.0.0.40.105;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS]`,
  tiktok: `${IPHONE} Mobile/15E148 musical_ly_34.1.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/GB WKWebView/1 BytedanceWebview/d8a21c6`,
  snapchat: `${IPHONE} Mobile/15E148 Snapchat/13.20.0.43 (like Safari/8618.1.15.10.15, panda)`,
  line: `${IPHONE} Mobile/15E148 Safari Line/14.5.0`,
  wechat: `${IPHONE} Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/en`,
  googleApp: `${IPHONE} GSA/312.0.623963498 Mobile/15E148 Safari/604.1`,
  unknownIphoneApp: `${IPHONE} Mobile/15E148`,
  androidInstagram: `${ANDROID} Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 Instagram 343.0.0.33.101 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_GB; 627400398)`,
  androidFacebook: `${ANDROID} Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/478.0.0.41.86;]`,
  androidMessenger: `${ANDROID} Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/475.0.0.50.104;]`,
  androidWhatsApp: `${ANDROID} Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 WhatsApp/2.24.16.78`,
  androidWebView: `${ANDROID} Version/4.0 Chrome/120.0.6099.144 Mobile Safari/537.36`,
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0",
  androidEdge: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.0.0",
  windowsEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0",
};

// Which kind of device.
expect("An iPhone in Safari is an iPhone", platformOf(UA.safari), "iphone");
expect("An iPad that says it's a Mac, with a touch screen, counts as an iPhone or iPad", platformOf(UA.ipadAsMac, 5), "iphone");
expect("...and is called an iPad", appleDeviceName(UA.ipadAsMac, 5), "iPad");
expect("An older iPad is an iPad", appleDeviceName(UA.oldIpad), "iPad");
expect("An iPhone is called an iPhone", appleDeviceName(UA.safari), "iPhone");
expect("A real Mac (no touch screen) is a computer", platformOf(UA.ipadAsMac, 0), "desktop");
expect("An Android phone in Chrome is Android", platformOf(UA.androidChrome), "android");
expect("Firefox on Android is Android", platformOf(UA.androidFirefox), "android");
expect("Edge on Windows is a computer", platformOf(UA.windowsEdge), "desktop");
expect("Chrome on a Mac is a computer", platformOf(UA.macChrome), "desktop");
expect("Firefox on Linux is a computer", platformOf(UA.linuxFirefox), "desktop");

// Which browser.
expect("Safari is Safari", iosBrowserOf(UA.safari), "safari");
expect("Chrome on iPhone is Chrome", iosBrowserOf(UA.iphoneChrome), "chrome");
expect("Firefox on iPhone is Firefox", iosBrowserOf(UA.iphoneFirefox), "firefox");
expect("Edge on iPhone is Edge", iosBrowserOf(UA.iphoneEdge), "edge");
expect("Chrome on Android is Chrome", androidBrowserOf(UA.androidChrome), "chrome");
expect("Samsung Internet is Samsung's", androidBrowserOf(UA.samsung), "samsung");
expect("Firefox on Android is Firefox", androidBrowserOf(UA.androidFirefox), "firefox");
expect("Edge on Android is Edge", androidBrowserOf(UA.androidEdge), "edge");

// Apps' built-in browsers.
expect("Instagram on iPhone", inAppBrowserOf(UA.instagram), "Instagram");
expect("Facebook on iPhone", inAppBrowserOf(UA.facebook), "Facebook");
expect("Messenger on iPhone (not mistaken for Facebook)", inAppBrowserOf(UA.messenger), "Messenger");
expect("TikTok on iPhone", inAppBrowserOf(UA.tiktok), "TikTok");
expect("Snapchat on iPhone", inAppBrowserOf(UA.snapchat), "Snapchat");
expect("LINE on iPhone", inAppBrowserOf(UA.line), "LINE");
expect("WeChat on iPhone", inAppBrowserOf(UA.wechat), "WeChat");
expect("The Google app on iPhone", inAppBrowserOf(UA.googleApp), "the Google app");
expect("An iPhone app we can't name", inAppBrowserOf(UA.unknownIphoneApp), "an app");
expect("Instagram on Android", inAppBrowserOf(UA.androidInstagram), "Instagram");
expect("Facebook on Android", inAppBrowserOf(UA.androidFacebook), "Facebook");
expect("Messenger on Android (not mistaken for Facebook)", inAppBrowserOf(UA.androidMessenger), "Messenger");
expect("WhatsApp on Android", inAppBrowserOf(UA.androidWhatsApp), "WhatsApp");
expect("An Android app we can't name", inAppBrowserOf(UA.androidWebView), "an app");

// Proper browsers aren't mistaken for apps.
for (const name of ["safari", "iphoneChrome", "iphoneFirefox", "iphoneEdge", "androidChrome", "samsung", "androidFirefox", "androidEdge", "windowsEdge", "macChrome", "linuxFirefox"]) {
  expect(`${name} is a proper browser`, inAppBrowserOf(UA[name]), null);
}
expect("An iPad as a Mac is a proper browser", inAppBrowserOf(UA.ipadAsMac, 5), null);

console.log(failures === 0 ? "\nAll device checks passed." : `\n${failures} device check(s) failed.`);
process.exitCode = failures ? 1 : 0;
