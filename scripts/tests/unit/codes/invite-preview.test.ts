// What an invite link's preview card says (src/features/codes/invite-preview.ts),
// and which visitors are link-preview services rather than people
// (src/features/codes/link-preview-bots.ts).
import { describe, expect, it } from "vitest";
import {
  GENERAL_CARD,
  SHARE_DESCRIPTION,
  cardVersion,
  inviteCardPath,
  inviteHeading,
  inviteTitle,
} from "@/features/codes/invite-preview";
import { LINK_PREVIEW_BOTS } from "@/features/codes/link-preview-bots";
import { inAppBrowserOf } from "@/features/first-run/device";

describe("an invite link's card", () => {
  it("names the friend who invited you", () => {
    expect(inviteTitle({ kind: "person", name: "Sam" })).toBe("Sam invited you to Radia");
  });

  it("names the group you're joining", () => {
    expect(inviteTitle({ kind: "group", name: "Sunday Club" })).toBe("Join Sunday Club on Radia");
  });

  it("is a general invitation when the code doesn't match anyone", () => {
    expect(inviteTitle(null)).toBe("You’ve been invited to Radia");
  });

  it("marks only the name, so the picture can colour it", () => {
    expect(inviteHeading({ kind: "person", name: "Sam" }).filter((part) => part.name)).toEqual([{ text: "Sam", name: true }]);
    expect(inviteHeading({ kind: "group", name: "Sunday Club" }).filter((part) => part.name)).toEqual([
      { text: "Sunday Club", name: true },
    ]);
    expect(inviteHeading(null).some((part) => part.name)).toBe(false);
  });

  it("keeps a name exactly as it is, spaces and symbols included", () => {
    expect(inviteTitle({ kind: "person", name: "Mary  Jane" })).toBe("Mary  Jane invited you to Radia");
    expect(inviteHeading({ kind: "group", name: "A & B" }).filter((part) => part.name)).toEqual([{ text: "A & B", name: true }]);
  });

  it("describes Radia the same way on every card", () => {
    expect(SHARE_DESCRIPTION).toBe("Pick a song every week. See your friends’ picks on Sunday at 1pm.");
  });
});

describe("an invite card's picture address", () => {
  const sam = { kind: "person", name: "Sam" } as const;

  it("is the code's own picture, ending with a fingerprint of the name", () => {
    expect(inviteCardPath("K7MP3QXR", sam)).toBe(`/invite-preview/add/K7MP3QXR/card/${cardVersion(sam)}`);
    expect(inviteCardPath("K7MP3QXR", { kind: "group", name: "Sunday Club" })).toMatch(
      /^\/invite-preview\/join\/K7MP3QXR\/card\/[a-z0-9]{1,16}$/,
    );
  });

  it("is one address however the code was typed, so Vercel keeps just one", () => {
    for (const typed of ["k7mp3qxr", "K7MP-3QXR", "k7-mp-3q-xr"]) {
      expect(inviteCardPath(typed, sam), typed).toBe(inviteCardPath("K7MP3QXR", sam));
    }
  });

  it("changes when the name changes, so no chat app or server shows a picture kept from before", () => {
    expect(cardVersion({ kind: "person", name: "Sam" })).not.toBe(cardVersion({ kind: "person", name: "Samantha" }));
    expect(cardVersion({ kind: "person", name: "Sam" })).not.toBe(cardVersion({ kind: "person", name: "sam" }));
    expect(cardVersion({ kind: "person", name: "Sunday Club" })).not.toBe(cardVersion({ kind: "group", name: "Sunday Club" }));
    expect(cardVersion({ kind: "group", name: "Zoë’s 🎶" })).not.toBe(cardVersion({ kind: "group", name: "Zoe’s 🎶" }));
  });

  it("stays the same for the same name, so it can be kept", () => {
    expect(cardVersion({ kind: "person", name: "Sam" })).toBe(cardVersion({ kind: "person", name: "Sam" }));
    expect(cardVersion({ kind: "group", name: "Zoë’s 🎶" })).toMatch(/^[a-z0-9]{1,16}$/);
  });

  it("is one shared general picture when the code doesn't match anyone", () => {
    expect(GENERAL_CARD).toBe("/invite-preview/card");
    expect(inviteCardPath("ZZZZ2222", null)).toBe(GENERAL_CARD);
    expect(inviteCardPath("ZZZZ3333", null)).toBe(GENERAL_CARD);
  });
});

describe("link-preview services", () => {
  const services = {
    iMessage:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
    WhatsApp: "WhatsApp/2.23.20.0 A",
    Signal: "WhatsApp/2",
    Telegram: "TelegramBot (like TwitterBot)",
    "Messenger and Instagram": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    Discord: "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    Slack: "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    Teams: "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
    Snapchat: "Mozilla/5.0 (compatible; Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots)",
    "WhatsApp on an iPhone": "WhatsApp/2.23.18.78 i",
    "WhatsApp in lower case": "whatsapp/2.24.1.0 A",
    LINE: "facebookexternalhit/1.1;line-poker/1.0",
    KakaoTalk: "facebookexternalhit/1.1; kakaotalk-scrap/1.0; +https://devtalk.kakao.com/",
    LinkedIn: "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    X: "Twitterbot/1.0",
    Mastodon: "http.rb/5.1.1 (Mastodon/4.2.1; +https://mastodon.social/)",
    Pinterest: "Pinterestbot/1.0 (+http://www.pinterest.com/bot.html)",
    "Sogou's fetcher": "Sogou web spider/4.0(+http://www.sogou.com/docs/help/webmasters.htm#07)",
  };
  const people = {
    "Safari on an iPhone":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    "Chrome on Android":
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    "Instagram's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_GB; en-GB; scale=3.00; 1179x2556; 652839826)",
    "Facebook's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBBV/123;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBCR/;FBID/phone;FBLC/en_GB;FBOP/80]",
    "Snapchat's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.17.0.40 (like Safari/8618.1.15.10.15, panda)",
    "Telegram's built-in browser":
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.5.3 (Google Pixel 8; Android 14; SDK 34; HIGH)",
    "Chrome on an iPhone":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
    "Firefox on an iPhone":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15",
    "DuckDuckGo on an iPhone":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15",
    "Samsung Internet":
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
    "Chrome on a computer":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "X's built-in browser":
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 TwitterAndroid",
    "LinkedIn's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30.1",
    "Pinterest's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [Pinterest/iOS]",
    "Discord's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/250.0",
    "KakaoTalk's built-in browser":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.5",
    "No User-Agent at all": "",
    "Sogou's phone browser":
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SogouMSE,SogouMobileBrowser/5.29.2",
  };

  it("recognises the services that make preview cards", () => {
    for (const [name, agent] of Object.entries(services)) expect(LINK_PREVIEW_BOTS.test(agent), name).toBe(true);
  });

  it("never mistakes a person for one, even in an app's built-in browser", () => {
    for (const [name, agent] of Object.entries(people)) expect(LINK_PREVIEW_BOTS.test(agent), name).toBe(false);
  });

  // The same built-in browsers the first-run setup recognises
  // (scripts/tests/logic/device.mjs), so the two lists can't drift apart.
  it("never counts a browser the first-run setup knows as an app's built-in one", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
    const android =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36";
    const inApp = [
      `${iphone} Mobile/22F76 Instagram 385.0.0.33.94 (iPhone15,3; iOS 18_5; en_GB; en-GB; scale=3.00; 1290x2796; 754398254; IABMV/1)`,
      `${iphone} Mobile/22F76 [FBAN/FBIOS;FBAV/519.0.0.40.103;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBLC/en_GB]`,
      `${iphone} Mobile/22F76 [FBAN/MessengerForiOS;FBAV/509.0.0.40.105;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS]`,
      `${iphone} Mobile/15E148 musical_ly_34.1.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/GB WKWebView/1 BytedanceWebview/d8a21c6`,
      `${iphone} Mobile/15E148 Snapchat/13.20.0.43 (like Safari/8618.1.15.10.15, panda)`,
      `${iphone} Mobile/15E148 Safari Line/14.5.0`,
      `${iphone} Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/en`,
      `${iphone} GSA/312.0.623963498 Mobile/15E148 Safari/604.1`,
      `${android} Instagram 343.0.0.33.101 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_GB; 627400398)`,
      `${android} [FB_IAB/FB4A;FBAV/478.0.0.41.86;]`,
      `${android} [FB_IAB/Orca-Android;FBAV/475.0.0.50.104;]`,
      `${android} WhatsApp/2.24.16.78`,
    ];
    for (const agent of inApp) {
      expect(inAppBrowserOf(agent), agent).not.toBeNull();
      expect(LINK_PREVIEW_BOTS.test(agent), agent).toBe(false);
    }
  });
});
