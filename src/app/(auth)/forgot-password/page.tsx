import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";

export const metadata: Metadata = { title: "Forgot your password?" };

// Asks for a link to reset a forgotten password. Logged-in people are sent
// Home by the proxy, as from /login.
export default function ForgotPasswordPage() {
  return (
    <>
      <Card>
        <h2 className="mb-2 text-2xl font-semibold">Forgot your password?</h2>
        <p className="mb-5 text-text-muted">
          Enter the email you signed up with, and we’ll send you a link to choose a new one.
        </p>
        <ForgotPasswordForm />
        <p className="mt-4 text-center text-sm text-text-muted">
          Signed up with Google? Use Continue with Google on the log-in page.
        </p>
      </Card>
      <p className="mt-6 text-center text-text-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-semibold text-lilac underline-offset-4 hover:underline">
          Back to log in
        </Link>
      </p>
    </>
  );
}
