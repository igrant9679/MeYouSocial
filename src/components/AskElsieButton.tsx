"use client";

/**
 * Opens Elsie's pane with `words` in her box, not sent (AssistantDock's assistant:draft); no words, she just opens.
 * The owner's guide uses it for its one main button and its "Try it" steps (2026-12-07).
 */
export function AskElsieButton({ words = null, className, children, data }: { words?: string | null; className: string; children: React.ReactNode; data?: string }) {
  return (
    <button
      type="button"
      className={className}
      data-ask-elsie={data}
      onClick={() => window.dispatchEvent(new CustomEvent("assistant:draft", { detail: words }))}
    >
      {children}
    </button>
  );
}
