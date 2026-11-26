import type { ReactNode } from "react";

// Shared look for the log-in and sign-up pages.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <header className="mb-8 text-center">
        <h1 className="font-script text-6xl text-lilac">Radia</h1>
        <p className="mt-3 text-mist">One song each, revealed together every Sunday.</p>
      </header>
      {children}
    </main>
  );
}
