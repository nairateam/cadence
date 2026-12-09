import Link from "next/link";

export function NotFound() {
  return (
    <main className="pt-safe flex min-h-dvh flex-col items-center justify-center gap-4 px-8 text-center">
      <p className="font-serif text-2xl font-semibold">Book not found</p>
      <p className="text-sm text-ink-2">It may have been removed from this device.</p>
      <Link href="/" className="rounded-full bg-ink px-5 py-3 text-sm font-semibold text-paper">
        Back to library
      </Link>
    </main>
  );
}
