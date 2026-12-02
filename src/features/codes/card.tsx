import type { ReactNode } from "react";
import { QrCode } from "@/features/codes/qr-code";
import { ShareLinkButton } from "@/features/codes/share-link";
import { formatCode } from "@/features/codes/codes";

// A code with its QR code and a "Share link" button: your personal code on
// People, or a group's invite code on its page. Both open in a slide-up
// sheet (see CodeSheetButton), which has the title, so this is just the
// contents, centred: a big QR code, the code, a hint and the buttons.
// `children` adds buttons, such as "New code".
export function CodeCard({
  code,
  link,
  hint,
  share,
  children,
}: {
  code: string;
  link: string; // what the QR code opens, e.g. https://…/add/K7MP3QXR
  hint: string;
  share: { title: string; text: string };
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center pt-2 pb-2 text-center">
      <div className="rounded-3xl bg-white p-2.5 shadow-xl shadow-black/30">
        <QrCode value={link} label={`QR code for ${formatCode(code)}`} className="size-52" />
      </div>
      <p className="mt-4 font-mono text-2xl font-semibold tracking-wider text-white" data-code={code}>
        {formatCode(code)}
      </p>
      <p className="mt-1 max-w-xs text-sm text-balance text-mist">{hint}</p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <ShareLinkButton url={link} title={share.title} text={share.text} />
        {children}
      </div>
    </div>
  );
}
