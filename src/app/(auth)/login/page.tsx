import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <>
      <Card>
        <h2 className="mb-5 text-2xl font-semibold">Log in</h2>
        <LoginForm />
      </Card>
      <p className="mt-6 text-center text-mist">
        New here?{" "}
        <Link
          href="/signup"
          className="font-semibold text-lilac underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
