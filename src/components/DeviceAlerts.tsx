"use client";

import { useEffect, useState, useTransition } from "react";
import { removeAlertDeviceAction, testAlertAction, turnOnAlertsAction, type AlertsAnswer } from "@/app/actions/device-alerts";

export type DeviceRow = { id: string; name: string; since: string; stopped: string | null };
type Here = "looking" | "unsupported" | "install" | "blocked" | "off" | "on";

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const text = (b: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(b ?? new ArrayBuffer(0)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function lookHere(known: boolean): Promise<Here> {
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return apple ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  return sub && known && Notification.permission === "granted" ? "on" : "off";
}

/** Alerts on the reader's own devices: turn this one on or off, test it, and see the others (Notifications, `#alerts`). */
export function DeviceAlerts({ alertKey, thisId, devices }: { alertKey: string | null; thisId: string | null; devices: DeviceRow[] }) {
  const [here, setHere] = useState<Here>("looking");
  const [said, setSaid] = useState<AlertsAnswer | null>(null);
  const [busy, start] = useTransition();
  const known = devices.some((d) => d.id === thisId && !d.stopped);

  useEffect(() => {
    let live = true;
    lookHere(known).then((h) => { if (live) setHere(h); }, () => { if (live) setHere("unsupported"); });
    return () => { live = false; };
  }, [known]);

  const turnOn = () => start(async () => {
    setSaid(null);
    try {
      const asked = await Notification.requestPermission();
      if (asked !== "granted") {
        setHere(asked === "denied" ? "blocked" : "off");
        setSaid({ ok: false, text: "Your browser wasn't given permission to show notifications, so alerts stay off." });
        return;
      }
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const reg = await navigator.serviceWorker.ready;
      // A fresh one each time: an old one may be tied to someone who used this browser before.
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(alertKey!) });
      const r = await turnOnAlertsAction({ endpoint: sub.endpoint, p256dh: text(sub.getKey("p256dh")), auth: text(sub.getKey("auth")) });
      if (!r.ok) await sub.unsubscribe();
      setSaid(r);
      setHere(r.ok ? "on" : "off");
    } catch (e) {
      console.warn("[alerts]", e);
      setSaid({ ok: false, text: "This browser couldn't turn alerts on. Some block them in private windows, or when Google's services are off in their settings." });
    }
  });

  const remove = (id: string) => start(async () => {
    const r = await removeAlertDeviceAction(id);
    if (id === thisId) {
      await (await (await navigator.serviceWorker?.getRegistration("/"))?.pushManager.getSubscription())?.unsubscribe().catch(() => false);
      setHere("off");
    }
    setSaid(r);
  });

  // This browser has its own buttons above only while alerts are on in it; a row it no longer honours can be seen and removed.
  const others = devices.filter((d) => d.id !== thisId || d.stopped || (here !== "on" && here !== "looking"));
  return (
    <section id="alerts" className="card mt-2 scroll-mt-24" data-alerts={here}>
      <h2 className="text-sm font-semibold mb-1">Alerts on your phone or computer</h2>
      <p className="text-xs text-[var(--mute)] mb-3">
        A short alert when something needs you, with Publisher closed too. It shows the title of the post or article, on a locked screen as well if your device allows it.
        Turn it on once on each device you want it on. What alerts you is chosen below, under Delivery.
      </p>
      {!alertKey ? (
        <p className="text-xs" style={{ color: "var(--amber-on)" }}>Alerts can&apos;t be turned on right now: Publisher&apos;s own key for them couldn&apos;t be read. Tell the platform operator.</p>
      ) : here === "install" ? (
        <p className="text-xs">
          On an iPhone or iPad, add Publisher to the Home Screen first: in Safari press <b>Share</b>, then <b>Add to Home Screen</b>. Open it from there, sign in, and turn alerts on here.
          It needs iOS 16.4 or later.
        </p>
      ) : here === "unsupported" ? (
        <p className="text-xs">This browser can&apos;t show alerts. Chrome, Edge, Firefox and Safari can.</p>
      ) : here === "blocked" ? (
        <p className="text-xs">Notifications from this site are blocked in this browser. Allow them in the browser&apos;s site settings, then reload this page.</p>
      ) : here === "on" ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold" style={{ color: "var(--green-on)" }}>On for this device</span>
          <button type="button" className="btn sm" disabled={busy} onClick={() => start(async () => setSaid(await testAlertAction()))}>Send a test</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => remove(thisId!)}>Turn off here</button>
        </div>
      ) : (
        <button type="button" className="btn sm" disabled={busy || here === "looking"} onClick={turnOn}>{busy ? "Turning on…" : "Turn on for this device"}</button>
      )}
      <p role="status" className="text-xs mt-2 empty:hidden" style={{ color: said?.ok ? "var(--green-on)" : "var(--rose-on)" }}>{said?.text}</p>
      {others.length > 0 && (
        <ul className="mt-3 text-xs" data-alert-devices>
          {others.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] py-1.5">
              <span className="flex-1 min-w-40">
                <b>{d.name}</b>{" "}
                {d.stopped
                  ? <span style={{ color: "var(--amber-on)" }}>stopped on {d.stopped}. Turn it on again there.</span>
                  : <span className="text-[var(--mute)]">on since {d.since}</span>}
              </span>
              <button type="button" className="btn sm" disabled={busy} onClick={() => remove(d.id)} aria-label={`Remove ${d.name}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
