/** One card in the middle of an empty page: what a client reads when a link doesn't open, or once they have answered. */
export function ClientNote({ title, text, marker, children }: { title: string; text: string; marker: string; /** Under the card: what else the link holds. */ children?: React.ReactNode }) {
  return (
    <main className="min-h-screen grid place-items-center p-6" data-approval-state={marker}>
      <div className="max-w-md w-full flex flex-col gap-3">
        <div className="card text-center">
          <h1 className="font-mono font-bold text-lg mb-1">{title}</h1>
          <p className="text-sm text-[var(--mute)] m-0 break-words">{text}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
