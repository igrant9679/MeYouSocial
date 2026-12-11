"use client";

import { useId, useState } from "react";

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  /** Override the browser's default validity message. */
  errorMessage?: string;
  labelClassName?: string;
  /**
   * Drawn at the right end of the label's line (sign-in's "Forgot password?"). It comes AFTER the
   * input in the page, so Tab still goes from the box before to this one; the grid only moves it up.
   */
  labelAside?: React.ReactNode;
};

// Input with inline, per-field validation. Validates on blur (so we don't nag
// mid-typing) and re-validates on input once the field has been touched. Uses the
// browser's native constraint validation (required / type / minLength / pattern),
// with an optional custom message. The submit still goes to the server action.
export function ValidatedInput({ label, errorMessage, className = "", labelClassName, labelAside, ...props }: Props) {
  const [msg, setMsg] = useState("");
  const [touched, setTouched] = useState(false);
  const id = useId();
  const errId = `${id}-err`;

  function check(el: HTMLInputElement) {
    setMsg(el.checkValidity() ? "" : errorMessage ?? el.validationMessage);
  }
  const showError = touched && !!msg;

  const aside = !!labelAside;
  return (
    <div className={aside ? "grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1" : "flex flex-col gap-1"}>
      {label && (
        <label htmlFor={id} className={(labelClassName ?? "text-xs font-mono uppercase text-[var(--mute)]") + (aside ? " col-start-1 row-start-1" : "")}>
          {label}
          {props.required && <span aria-hidden className="text-[var(--rose-on)]"> *</span>}
        </label>
      )}
      <input
        {...props}
        id={id}
        aria-invalid={showError || undefined}
        aria-describedby={showError ? errId : undefined}
        onBlur={(e) => { setTouched(true); check(e.currentTarget); props.onBlur?.(e); }}
        onInput={(e) => { if (touched) check(e.currentTarget); props.onInput?.(e); }}
        className={className + (showError ? " !border-[var(--rose)]" : "") + (aside ? " col-span-2 row-start-2" : "")}
      />
      {aside && <div className="col-start-2 row-start-1 justify-self-end">{labelAside}</div>}
      {showError && (
        <span id={errId} role="alert" className={"text-2xs text-[var(--rose-on)]" + (aside ? " col-span-2" : "")}>{msg}</span>
      )}
    </div>
  );
}
