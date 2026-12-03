/**
 * Instant feedback on navigation.
 *
 * The conversation page is dynamic (it reads the record from disk), so a switch
 * cannot be perfectly instant. This skeleton appears in the same frame as the
 * click, which is the difference between "slow" and "frozen" — the content
 * arrives into the same geometry.
 */
export default function Loading() {
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <div className="h-4 w-40 animate-pulse rounded bg-accent" />
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[248px] shrink-0 border-r lg:block" />
        <div className="mx-auto w-full max-w-[720px] flex-1 space-y-3 px-6 py-8">
          <div className="h-4 w-3/4 animate-pulse rounded bg-accent" />
          <div className="h-4 w-full animate-pulse rounded bg-accent" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-accent" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-accent" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-accent" />
        </div>
      </div>
    </div>
  );
}
