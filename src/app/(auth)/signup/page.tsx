import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { SignupForm } from "@/components/signup-form";

export const metadata: Metadata = { title: "Sign up" };

export default function SignupPage() {
  return (
    <>
      <Card>
        <h2 className="mb-5 text-2xl font-semibold">Create your account</h2>
        <SignupForm />
      </Card>
      <p className="mt-6 text-center text-mist">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-semibold text-lilac underline-offset-4 hover:underline"
        >
          Log in
        </Link>
      </p>
    </>
  );
}
