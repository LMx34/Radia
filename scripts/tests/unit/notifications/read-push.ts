// For the notification tests that need to know what a device was sent: a
// device whose private key the test keeps, so the encrypted notification
// (RFC 8291, aes128gcm) that reached its pretend notification service can be
// opened and read, as the phone would.
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

export function readableDevice(label: string, userId: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const row = {
    endpoint: `https://push.test/${label}`,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: auth.toString("base64url"),
    user_id: userId,
  };

  // Opens what was sent to this device: the message as the app wrote it.
  function open(body: Uint8Array): unknown {
    const bytes = Buffer.from(body);
    const salt = bytes.subarray(0, 16);
    const idLength = bytes[20];
    const serverKey = bytes.subarray(21, 21 + idLength);
    const encrypted = bytes.subarray(21 + idLength);

    const secret = ecdh.computeSecret(serverKey);
    const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), serverKey]);
    const ikm = hmac(hmac(auth, secret), Buffer.concat([keyInfo, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
    const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);

    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
    const plain = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - 16)), decipher.final()]);
    let end = plain.length - 1;
    while (end >= 0 && plain[end] === 0) end -= 1; // padding, then the 0x02 delimiter
    return JSON.parse(plain.subarray(0, end).toString("utf8"));
  }

  return { row, label, open };
}

// What a device was sent, from the pretend notification services' fetch
// (fakePushServices in helpers.ts), or undefined if nothing reached it.
export function sentTo(fetchMock: { mock: { calls: unknown[][] } }, device: ReturnType<typeof readableDevice>): unknown {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith(`/${device.label}`)) as
    | [string, RequestInit]
    | undefined;
  if (!call?.[1].body) return undefined;
  return device.open(call[1].body as Uint8Array);
}
