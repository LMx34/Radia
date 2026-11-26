import type { ReactNode } from "react";
import { QrCode } from "@/components/qr-code";
import { ShareLinkButton } from "@/components/share-link";
import { formatCode } from "@/lib/codes";

// A code with its QR code and a "Share link" button: your personal code on
// People, or a group's invite code on its page. `children` adds buttons,
// such as "New code".
export function CodeCard({
  title,
  code,
  link,
  hint,
  share,
  children,
}: {
  title: string;
  code: string;
  link: string; // what the QR code opens, e.g. https://…/add/K7MP3QXR
  hint: string;
  share: { title: string; text: string };
  children?: ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-lilac/20 bg-plum/80 p-5 shadow-xl shadow-black/30">
      <h2 className="text-sm font-semibold tracking-wider text-mist uppercase">{title}</h2>
      <div className="mt-3 flex items-center gap-4">
        <div className="shrink-0 rounded-2xl bg-white p-1.5">
          <QrCode value={link} label={`QR code for ${formatCode(code)}`} className="size-32" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xl font-semibold tracking-wider text-white" data-code={code}>
            {formatCode(code)}
          </p>
          <p className="mt-1 text-xs text-balance text-mist">{hint}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ShareLinkButton url={link} title={share.title} text={share.text} />
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
