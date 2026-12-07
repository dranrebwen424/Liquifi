"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { insforge } from "@/lib/insforge-client";

/**
 * Live cross-device refresh for the event dashboard.
 *
 * Supabase rollout: polling is deliberate until private Broadcast is wired.
 * Postgres Changes would need publication and RLS verification; polling uses
 * the existing authenticated RSC queries, so it cannot widen row visibility.
 * InsForge keeps its event channel until the Supabase cutover.
 */
export function EventLiveRefresh({ eventId }: { eventId: string }) {
  const router = useRouter();
  const lastRefresh = useRef(0);
  const silentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silentFired = useRef(false);

  useEffect(() => {
    let disposed = false;

    const refresh = () => {
      if (disposed || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRefresh.current < 2000) return;
      lastRefresh.current = now;
      router.refresh();
    };

    if (!silentFired.current) {
      silentFired.current = true;
      silentTimer.current = setTimeout(refresh, 500);
    }

    if (process.env.NEXT_PUBLIC_DATA_BACKEND === "supabase") {
      // ponytail: 5s polling, replace with private Broadcast if latency matters.
      const interval = setInterval(refresh, 5000);
      const onVisible = () => {
        if (document.visibilityState === "visible") refresh();
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        disposed = true;
        if (silentTimer.current) clearTimeout(silentTimer.current);
        clearInterval(interval);
        document.removeEventListener("visibilitychange", onVisible);
      };
    }

    let subscribed = false;
    insforge.realtime.on("changed", refresh);
    insforge.realtime
      .connect()
      .then(async () => {
        if (disposed) return;
        const res = await insforge.realtime.subscribe(`event:${eventId}`);
        if (disposed) {
          if (res.ok) await insforge.realtime.unsubscribe(`event:${eventId}`);
          return;
        }
        subscribed = res.ok;
        if (!res.ok) console.error("[realtime] subscribe failed", res.error?.message);
      })
      .catch((err) => {
        if (!disposed) console.error("[realtime] connect failed", err);
      });

    return () => {
      disposed = true;
      if (silentTimer.current) clearTimeout(silentTimer.current);
      insforge.realtime.off("changed", refresh);
      if (subscribed) insforge.realtime.unsubscribe(`event:${eventId}`);
      insforge.realtime.disconnect();
    };
  }, [eventId, router]);

  return null;
}
