"use client";

import Link from "next/link";
import { useActionState, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import {
  addFriendWithCode,
  createGroup,
  joinGroupWithCode,
  type CodeFormState,
  type GroupFormState,
} from "@/features/people/actions";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import type { CodeKind } from "@/features/codes/codes";
import { MAX_GROUP_NAME_LENGTH } from "@/features/people/groups";
import { typedLimit } from "@/lib/text-length";

// The one button on an invite page: "Add friend" or "Join group".
export function AcceptCodeForm({ code, kind, label }: { code: string; kind: CodeKind; label: string }) {
  const [state, formAction, pending] = useActionState<CodeFormState, FormData>(
    kind === "group" ? joinGroupWithCode : addFriendWithCode,
    {},
  );
  return (
    <form action={formAction} className="mt-6 flex flex-col gap-2">
      <input type="hidden" name="code" value={code} />
      <SubmitButton pending={pending}>{label}</SubmitButton>
      <FormError message={state.error} />
    </form>
  );
}

type Panel = "friend" | "join" | "create";

// The buttons on People: three that each open a small form underneath, then
// Settings (a link to /settings).
export function PeopleActions() {
  const [open, setOpen] = useState<Panel | null>(null);
  const toggle = (panel: Panel) => setOpen((current) => (current === panel ? null : panel));

  return (
    <section aria-label="Add people">
      <div className="grid grid-cols-4 gap-2">
        <PanelButton panel="friend" open={open} onToggle={toggle} icon={<PersonPlusIcon />}>
          Add a friend
        </PanelButton>
        <PanelButton panel="join" open={open} onToggle={toggle} icon={<KeyIcon />}>
          Join a group
        </PanelButton>
        <PanelButton panel="create" open={open} onToggle={toggle} icon={<PlusIcon />}>
          Create a group
        </PanelButton>
        <Link href="/settings" className={`${TILE_CLASS} border-line bg-surface text-text-2 hover:border-line-strong`}>
          <GearIcon />
          Settings
        </Link>
      </div>
      <div id="people-panel">
        {/* One form for both codes, so switching between "Add a friend" and
            "Join a group" keeps the same box: the keyboard stays up and the
            page doesn't jump. */}
        {(open === "friend" || open === "join") && <CodeForm kind={open} />}
        {open === "create" && <CreateGroupForm />}
      </div>
    </section>
  );
}

// "Join a group with a code" on its own, for the "Add your first friends"
// card: a button that opens the same form underneath.
export function JoinGroupToggle() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls="join-group-panel"
        className={`flex w-full items-center justify-center gap-2 rounded-full border py-2.5 text-sm font-semibold transition ${
          open ? "border-lilac bg-lilac text-on-lilac" : "border-line text-text-2 hover:border-line-strong"
        }`}
      >
        <KeyIcon />
        Join a group with a code
      </button>
      <div id="join-group-panel">
        {open && <CodeForm kind="join" />}
      </div>
    </div>
  );
}

function PanelButton({
  panel,
  open,
  onToggle,
  icon,
  children,
}: {
  panel: Panel;
  open: Panel | null;
  onToggle: (panel: Panel) => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  const active = open === panel;
  return (
    <button
      type="button"
      onClick={() => onToggle(panel)}
      // Tapping doesn't take the cursor from a code box, so switching
      // between the two code forms keeps the keyboard up.
      onMouseDown={(event) => event.preventDefault()}
      aria-expanded={active}
      aria-controls="people-panel"
      className={`${TILE_CLASS} ${
        active
          ? "border-lilac bg-lilac text-on-lilac"
          : "border-line bg-surface text-text-2 hover:border-line-strong"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

const TILE_CLASS =
  "flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-center text-sm font-semibold transition";

const PANEL_CLASS =
  "mt-3 flex flex-col gap-3 rounded-[18px] border border-line bg-surface p-5 shadow-xl shadow-black/30";

const CODE_FORMS = {
  friend: {
    action: addFriendWithCode,
    label: "Your friend’s code",
    button: "Add friend",
    hint: "It’s on their People page. You’ll be friends straight away.",
  },
  join: {
    action: joinGroupWithCode,
    label: "The group’s code",
    button: "Join group",
    hint: "Anyone in the group can find it on the group’s page.",
  },
} as const;

type CodeKindShown = keyof typeof CODE_FORMS;
// Each answer remembers which form it came from.
type SentCodeState = CodeFormState & { kind?: CodeKindShown };

async function sendCode(_previous: SentCodeState, formData: FormData): Promise<SentCodeState> {
  const kind: CodeKindShown = formData.get("kind") === "join" ? "join" : "friend";
  return { ...(await CODE_FORMS[kind].action({}, formData)), kind };
}

// A friend's code or a group's code. Switching `kind` keeps the same box
// (clearing it). An answer only shows under the form it came from, and
// switching away and back drops it, along with the code it was about.
function CodeForm({ kind }: { kind: CodeKindShown }) {
  const { label, button, hint } = CODE_FORMS[kind];
  const [state, formAction, pending] = useActionState<SentCodeState, FormData>(sendCode, {});
  const [shownKind, setShownKind] = useState(kind);
  const [dropped, setDropped] = useState<SentCodeState | null>(null);
  if (shownKind !== kind) {
    setShownKind(kind);
    setDropped(state);
  }
  const box = useRef<HTMLInputElement>(null);
  useFocusOnOpen(box);
  const clearedFor = useRef(kind);
  useLayoutEffect(() => {
    if (clearedFor.current === kind) return;
    clearedFor.current = kind;
    if (box.current) box.current.value = "";
  }, [kind, box]);
  const ours = state.kind === kind && state !== dropped;

  return (
    <form action={formAction} className={PANEL_CLASS}>
      <input type="hidden" name="kind" value={kind} />
      <Field
        ref={box}
        label={label}
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        maxLength={20}
        placeholder="K7MP-3QXR"
        required
        hint={hint}
        onInput={toCapitals}
        defaultValue={ours ? state.values?.code : undefined}
      />
      <FormError message={ours ? state.error : undefined} />
      <SubmitButton pending={pending}>{button}</SubmitButton>
    </form>
  );
}

// Codes are capitals, so what you type shows in capitals (keeping the cursor
// where it was). The server accepts either.
function toCapitals(event: FormEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  const upper = input.value.toUpperCase();
  if (upper === input.value) return;
  const { selectionStart, selectionEnd } = input;
  input.value = upper;
  input.setSelectionRange(selectionStart, selectionEnd);
}

// Puts the cursor in the box as its form opens, without the browser
// scrolling to it first: the form's own "keep the button above the keyboard"
// (Field) then moves the page once, as the keyboard comes up. It runs during
// the tap that opened the form, which is when an iPhone allows the keyboard.
function useFocusOnOpen(box: RefObject<HTMLInputElement | null>) {
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, [box]);
}

function CreateGroupForm() {
  const [state, formAction, pending] = useActionState<GroupFormState, FormData>(createGroup, {});
  const box = useRef<HTMLInputElement>(null);
  useFocusOnOpen(box);
  return (
    <form action={formAction} className={PANEL_CLASS}>
      <Field
        ref={box}
        label="Group name"
        name="name"
        autoComplete="off"
        maxLength={typedLimit(MAX_GROUP_NAME_LENGTH)}
        placeholder="e.g. Uni crew"
        required
        hint="You’ll get a code and QR code to invite people."
        defaultValue={state.values?.name}
      />
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Create group</SubmitButton>
    </form>
  );
}

// A button that asks "Are you sure?" first, in Radia's own slide-up sheet,
// for things like leaving a group, then does it.
//   friends: the "✓ Friends" button on a friend's profile, which offers
//            "Remove friend" (like Instagram's "Following").
export function ConfirmButton({
  action,
  fields = {},
  title,
  message,
  confirmLabel,
  children,
  variant = "outline",
}: {
  action: (formData: FormData) => Promise<void>;
  fields?: Record<string, string>;
  title: string; // the question, e.g. "Leave Uni Crew?"
  message?: string; // what it means
  confirmLabel: string; // e.g. "Leave group"
  children: ReactNode;
  variant?: keyof typeof CONFIRM_STYLES;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        data-confirm-trigger
        onClick={() => setAsking(true)}
        className={CONFIRM_STYLES[variant]}
      >
        {variant === "friends" && <TickIcon />}
        {children}
        {variant === "friends" && <ChevronDownIcon />}
      </button>
      {asking && (
        <ConfirmSheet
          title={title}
          message={message}
          confirmLabel={confirmLabel}
          onConfirm={async () => {
            const formData = new FormData();
            for (const [name, value] of Object.entries(fields)) formData.set(name, value);
            await action(formData);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

const CONFIRM_STYLES = {
  outline:
    "min-h-11 rounded-full border border-line-strong px-4 text-sm font-medium text-text transition hover:bg-surface-raised",
  danger:
    "min-h-12 w-full rounded-full border border-rose-tint-line font-semibold text-rose-tint-text transition hover:bg-rose-tint",
  small:
    "min-h-11 rounded-full px-3 text-sm font-semibold text-text-muted transition hover:bg-rose-tint hover:text-rose-tint-text",
  friends:
    "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong bg-lilac-tint px-4 text-sm font-medium text-lilac-tint-text transition hover:bg-surface-raised active:scale-95",
};

function TickIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  className: "size-6",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function PersonPlusIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}
