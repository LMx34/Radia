// What an invite link's preview card says (src/features/codes/invite-preview.ts),
// and which visitors are link-preview services rather than people
// (src/features/codes/link-preview-bots.ts).
import { describe, expect, it } from "vitest";
import { SHARE_DESCRIPTION, inviteHeading, inviteTitle } from "@/features/codes/invite-preview";
import { LINK_PREVIEW_BOTS } from "@/features/codes/link-preview-bots";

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
});
