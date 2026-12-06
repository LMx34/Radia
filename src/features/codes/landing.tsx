import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { Card } from "@/components/card";
import { InAppBrowserNotice } from "@/features/first-run/in-app-browser-notice";
import { AcceptCodeForm } from "@/features/people/forms";
import { getCurrentUser } from "@/features/auth/current-user";
import { cleanCode, isCode } from "@/features/codes/codes";
import { createClient } from "@/lib/supabase/server";

// The page an invite link or QR code opens: /add/CODE (a person) or
// /join/CODE (a group). It says whose code it is; one tap makes you friends
// or puts you in the group. (Logged-out visitors never see this: they're
// sent to sign-up, which keeps the code.) In an app's built-in browser it
// also suggests switching to Safari or Chrome.
export function CodeLanding({ code }: { code: Promise<string> }) {
  return (
    <>
      <InAppBrowserNotice />
      <Suspense fallback={<div className="h-72 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
        {code.then((typed) => (
          <Landing typed={typed} />
        ))}
      </Suspense>
    </>
  );
}

async function Landing({ typed }: { typed: string }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const code = cleanCode(typed);
  const supabase = await createClient();
  const { data, error } = isCode(code)
    ? await supabase.rpc("check_code", { p_code: code })
    : { data: [], error: null };
  if (error) console.error("Checking a code failed:", error.code, error.message);
  const match = data?.[0];

  if (!match) {
    return (
      <Message
        title="This code doesn’t work"
        text="It may have been replaced with a new one. Ask whoever gave it to you for their latest code."
        link={{ href: "/people", label: "Go to People" }}
      />
    );
  }

  if (match.kind === "person") {
    const name = match.target_name;
    if (match.status === "yourself") {
      return (
        <Message
          title="That’s your own code"
          text="Share it with friends, so they can add you."
          link={{ href: "/people", label: "Go to People" }}
        />
      );
    }
    if (match.status === "already") {
      return (
        <Message
          title={`You and ${name} are already friends`}
          link={{ href: `/people/${match.target_id}`, label: `See ${name}’s profile` }}
        />
      );
    }
    return (
      <Card>
        <div className="flex flex-col items-center text-center">
          <Avatar name={name} size="lg" />
          <h1 className="mt-4 text-2xl font-semibold text-balance">Add {name} as a friend?</h1>
          <p className="mt-2 text-balance text-text-muted">
            You’ll see each other’s songs every Sunday, and nobody has to accept anything.
          </p>
        </div>
        <AcceptCodeForm code={code} kind="person" label="Add friend" />
      </Card>
    );
  }

  const name = match.target_name;
  if (match.status === "already") {
    return (
      <Message
        title={`You’re already in ${name}`}
        link={{ href: `/groups/${match.target_id}`, label: `Go to ${name}` }}
      />
    );
  }
  const members = match.member_count === 1 ? "1 member" : `${match.member_count} members`;
  return (
    <Card>
      <div className="flex flex-col items-center text-center">
        <span className="grid size-24 place-items-center rounded-full bg-lilac/15 text-lilac">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-11"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
          </svg>
        </span>
        <h1 className="mt-4 text-2xl font-semibold text-balance">Join {name}?</h1>
        <p className="mt-2 text-balance text-text-muted">
          {members}. You’ll see everyone’s songs every Sunday.
        </p>
      </div>
      <AcceptCodeForm code={code} kind="group" label="Join group" />
    </Card>
  );
}

function Message({
  title,
  text,
  link,
}: {
  title: string;
  text?: string;
  link: { href: string; label: string };
}) {
  return (
    <Card>
      <h1 className="text-2xl font-semibold text-balance">{title}</h1>
      {text && <p className="mt-2 text-balance text-text-muted">{text}</p>}
      <Link
        href={link.href}
        className="mt-6 block rounded-full bg-lilac py-3 text-center font-semibold text-on-lilac transition hover:bg-lilac-hover"
      >
        {link.label}
      </Link>
    </Card>
  );
}
