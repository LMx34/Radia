// What an invite link's preview card says (src/features/codes/invite-preview.ts),
// and which visitors are link-preview services rather than people
// (src/features/codes/link-preview-bots.ts).
import { describe, expect, it } from "vitest";
import { SHARE_DESCRIPTION, inviteHeading, inviteTitle } from "@/features/codes/invite-preview";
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

  it("describes Radia the same way on every card", () => {
    expect(SHARE_DESCRIPTION).toBe("Pick a song every week. See your friends’ picks on Sunday at 1pm.");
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
