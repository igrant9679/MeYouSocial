/** The Inbox's loading state (E-SHL-14): its own shape — a sentence, the two tabs, then the list beside the open item. */
export default function Loading() {
  return (
    <div className="w-full" aria-busy="true" aria-label="Loading the Inbox">
      <div className="shimmer h-7 w-48 mb-2" />
      <div className="shimmer h-3.5 w-96 max-w-full mb-4" />
      <div className="shimmer h-6 w-64 max-w-full mb-4" />
      <div className="grid grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)] gap-3 items-start">
        <div className="card !p-2 hidden lg:flex flex-col gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="shimmer h-12 w-full rounded-lg" />
          ))}
        </div>
        <div className="card flex flex-col gap-3">
          <div className="shimmer h-9 w-72 max-w-full" />
          <div className="shimmer h-6 w-2/3" />
          <div className="shimmer h-24 w-full" />
          <div className="shimmer h-3 w-3/5" />
        </div>
      </div>
    </div>
  );
}
