import Link from "next/link";

// Shown for addresses that don't exist (or a profile or post that doesn't).
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-10 text-center">
      <p className="font-script text-5xl text-wordmark">Radia</p>
      <h1 className="mt-6 text-2xl font-semibold">We couldn’t find that page</h1>
      <p className="mt-2 text-text-muted">The link might be wrong, or it may have moved.</p>
      <Link
        href="/"
        className="mt-6 rounded-full bg-lilac px-6 py-3 font-semibold text-on-lilac transition hover:bg-lilac-hover"
      >
        Back to the countdown
      </Link>
    </main>
  );
}
