import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";
import { RESET_LINK_INCOMPLETE_MESSAGE } from "@/features/auth/rules";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false },
};

// Where a password reset email's link goes
// (/reset-password?token_hash=…&type=recovery). Opening it uses nothing up:
// the link is checked only when the new password is saved, so email apps
// that open links to scan them don't spoil it. It opens logged in or out.
export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <Suspense fallback={<ResetPasswordCard />}>
      {searchParams.then(({ token_hash, type }) => (
        <ResetPassword
          tokenHash={typeof token_hash === "string" && type === "recovery" ? token_hash.trim() : ""}
        />
      ))}
    </Suspense>
  );
}

// The card on its own, while the link's address is read (never the
// "isn't complete" message, which would flash before the form).
function ResetPasswordCard({ children }: { children?: ReactNode }) {
  return (
    <Card>
      <h2 className="mb-5 text-2xl font-semibold">Choose a new password</h2>
      {children}
    </Card>
  );
}

function ResetPassword({ tokenHash }: { tokenHash: string }) {
  return (
    <ResetPasswordCard>
      {tokenHash ? (
        <ResetPasswordForm tokenHash={tokenHash} />
      ) : (
        <>
          <p role="alert" className="mb-5 text-text-2">
            {RESET_LINK_INCOMPLETE_MESSAGE}
          </p>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 items-center font-semibold text-lilac underline-offset-4 hover:underline"
          >
            Ask for a new link
          </Link>
        </>
      )}
    </ResetPasswordCard>
  );
}
