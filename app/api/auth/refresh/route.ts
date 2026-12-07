import type { CookieMethodsServer } from "@supabase/ssr";
import { createRefreshAuthRouter } from "@insforge/sdk/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE_MAX_AGE } from "@/lib/session";
import { createSupabaseServer } from "@/lib/supabase-server";

const legacyRefresh = createRefreshAuthRouter({
  // Keep the refresh cookie persistent on client-side auto-refresh too —
  // matches the sliding window pinned in proxy.ts and the login route.
  options: { refreshToken: { maxAge: REFRESH_COOKIE_MAX_AGE } },
});

export async function POST(req: NextRequest) {
  if (process.env.LIQUIFI_DATA_BACKEND !== "supabase") {
    return legacyRefresh.POST(req);
  }

  try {
    const pending = new Map<
      string,
      Parameters<NonNullable<CookieMethodsServer["setAll"]>>[0][number]
    >();
    const supabase = createSupabaseServer({
      getAll: () => req.cookies.getAll(),
      setAll: (updates) => {
        for (const cookie of updates) pending.set(cookie.name, cookie);
      },
    });
    const { data, error } = await supabase.auth.getClaims();
    const response = NextResponse.json(
      { success: !error && Boolean(data?.claims) },
      { status: error ? 401 : 200 },
    );
    for (const { name, value, options } of pending.values()) {
      response.cookies.set(name, value, options);
    }
    return response;
  } catch (error) {
    console.error("[auth/refresh] supabase", error);
    return NextResponse.json({ success: false }, { status: 503 });
  }
}
