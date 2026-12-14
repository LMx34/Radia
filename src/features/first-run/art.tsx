import Image from "next/image";
import type { ReactNode } from "react";

// Pictures for the first-run setup: little icons that look like the buttons
// people need to find, copies of Safari's own buttons and sheets, a Home
// Screen with Radia on it, and a notification.

// The blue of iOS's own "Add" button, so the copy of it looks like the real
// thing. It's Apple's colour, not one of Radia's, so it's used nowhere else.
export const IOS_BLUE = "#0071e3";

function Icon({ children, className = "size-5" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

// Safari's ⋯ button, beside the address bar (iOS 26).
export function MoreIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="7.5" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </Icon>
  );
}

// The Share button: a box with an arrow coming out of the top.
export function ShareIcon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M8.5 10H6.5a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-2" />
    </Icon>
  );
}

// "Add to Home Screen": a plus in a rounded square.
export function AddIcon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </Icon>
  );
}

// The three dots on Safari's round ⋯ button (iOS 26).
export function DotsIcon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="5.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
    </Icon>
  );
}

// One of Safari's round buttons, 52px (or 28px, inside a line of text).
export function SafariButton({ small = false, children }: { small?: boolean; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={
        small
          ? "mx-0.5 inline-grid size-7 place-items-center rounded-full border border-line-strong bg-surface-raised align-middle text-text [&_svg]:size-4"
          : "grid size-[52px] shrink-0 place-items-center rounded-full border border-line-strong bg-surface-raised text-text shadow-lg shadow-black/30 [&_svg]:size-6"
      }
    >
      {children}
    </span>
  );
}

// "Then": a short arrow pointing right.
export function ArrowRightIcon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5" />
    </Icon>
  );
}

// The small curved arrow from one step's card down to the next, which sits a
// little further right.
export function CurvedArrow() {
  return (
    <svg
      viewBox="0 0 40 20"
      aria-hidden="true"
      className="h-5 w-10 text-lilac opacity-55"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 1.5C6 10.5 13 15 32 15" />
      <path d="M28 11 32.5 15 28 19" />
    </svg>
  );
}

// A copy of the "Add to Home Screen" row in Safari's share sheet.
export function ShareSheetRowArt() {
  return (
    <span className="flex items-center justify-between gap-3 rounded-[14px] bg-surface-raised px-4 py-2.5 text-[17px] text-text">
      Add to Home Screen
      <AddIcon className="size-6 shrink-0" />
    </span>
  );
}

// A copy of the top bar of the "Add to Home Screen" sheet, with a ring round
// the blue "Add" button.
export function AddSheetBarArt() {
  return (
    <span
      aria-hidden="true"
      className="flex items-center justify-between gap-2 rounded-[14px] bg-surface-raised py-2.5 pr-3 pl-3.5"
    >
      <span className="text-[15px] text-text-muted">Cancel</span>
      <span className="text-[13px] font-semibold whitespace-nowrap text-text">Add to Home Screen</span>
      <span
        className="rounded-full px-3.5 py-1 text-[15px] font-semibold text-white ring-2 ring-lilac ring-offset-2 ring-offset-surface-raised"
        style={{ backgroundColor: IOS_BLUE }}
      >
        Add
      </span>
    </span>
  );
}

// For the notifications step: when the Sunday nudge comes, the songs dropping,
// and friends.
export function ClockIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </Icon>
  );
}

export function MusicNoteIcon() {
  return (
    <Icon>
      <path d="M9 18V6l11-2.5v12" />
      <path d="M9 9.5l11-2.5" />
      <ellipse cx="6.5" cy="18" rx="2.5" ry="2" fill="currentColor" />
      <ellipse cx="17.5" cy="15.5" rx="2.5" ry="2" fill="currentColor" />
    </Icon>
  );
}

export function PersonPlusIcon() {
  return (
    <Icon>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" />
    </Icon>
  );
}

// "Open as Web App", switched on.
export function SwitchOnIcon() {
  return (
    <svg viewBox="0 0 32 20" aria-hidden="true" className="h-5 w-8">
      <rect x="1" y="1" width="30" height="18" rx="9" fill="#34c759" />
      <circle cx="21" cy="10" r="7" fill="#fff" />
    </svg>
  );
}

// Chrome's menu button on Android: three dots, one above the other.
export function MenuIcon() {
  return (
    <Icon>
      <circle cx="12" cy="5.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18.5" r="1.3" fill="currentColor" stroke="none" />
    </Icon>
  );
}

// Installing: an arrow down into a phone.
export function InstallIcon() {
  return (
    <Icon>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M12 7v7M9 11l3 3 3-3M10.5 18.5h3" />
    </Icon>
  );
}

// Safari's compass, for "Open in Safari".
export function CompassIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5z" />
    </Icon>
  );
}

export function CopyIcon() {
  return (
    <Icon className="size-4">
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
    </Icon>
  );
}

export function SettingsIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
    </Icon>
  );
}

export function BellIcon() {
  return (
    <Icon>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </Icon>
  );
}

// Radia's own app icon (the stereo), as it looks on a Home Screen.
export function AppIcon({ size = 44 }: { size?: number }) {
  return (
    <Image
      src="/icon-192.png"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[22%] shadow-lg shadow-black/40"
    />
  );
}

// A Home Screen with Radia on it, among a few blank apps.
export function HomeScreenArt() {
  const blank = <span className="size-11 rounded-[22%] bg-lilac/10 ring-1 ring-lilac/10" />;
  return (
    <div aria-hidden="true" className="mx-auto w-56 rounded-[2rem] border border-line bg-surface p-4 shadow-xl shadow-black/40">
      <div className="grid grid-cols-4 justify-items-center gap-x-2 gap-y-3">
        {blank}
        {blank}
        {blank}
        {blank}
        {blank}
        <span className="flex flex-col items-center gap-1">
          <span className="rounded-[22%] ring-2 ring-lilac/70 ring-offset-2 ring-offset-surface">
            <AppIcon size={44} />
          </span>
          <span className="text-[10px] font-medium text-text">Radia</span>
        </span>
        {blank}
        {blank}
      </div>
    </div>
  );
}

// A notification as it arrives on the reveal. "wide" fills the screen's width
// (its message then takes two lines on a phone, not three).
export function NotificationArt({ wide = false }: { wide?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`mx-auto flex w-full items-start gap-3 rounded-[18px] border border-line bg-white/10 text-left shadow-xl shadow-black/40 backdrop-blur ${wide ? "p-3" : "max-w-80 p-3.5"}`}
    >
      <AppIcon size={38} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-text">Radia</span>
          <span className="text-xs text-text-muted">now</span>
        </span>
        <span className="mt-0.5 block text-sm leading-snug text-text-2">
          They’re out! Come and see what songs your friends have been loving this week
        </span>
      </span>
    </div>
  );
}
