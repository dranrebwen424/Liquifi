import { createAuthActions, type CookieWriter } from "@insforge/sdk/ssr";
import type { CookieMethodsServer } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";

async function supabaseLogout(req: NextRequest): Promise<NextResponse> {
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
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return NextResponse.json({ success: false, error: "Failed to sign out." }, { status: 500 });
    const response = NextResponse.json({ success: true });
    for (const { name, value, options } of pending.values()) {
      response.cookies.set(name, value, options);
    }
    response.cookies.set("user_role", "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    console.error("[auth/logout] supabase", error);
    return NextResponse.json({ success: false, error: "Something went wrong." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (process.env.LIQUIFI_DATA_BACKEND === "supabase") return supabaseLogout(req);
  try {
    // Buffer for auth cookies the SDK sets via responseCookies.
    // signOut() will clear these cookies; we apply them to the response.
    const pendingCookies: Array<{ name: string; value: string }> = [];
    const pendingCookieOpts = new Map<string, Record<string, unknown>>();

    const auth = createAuthActions({
      baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL!,
      anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY!,
      responseCookies: {
        set: (name, value, opts) => {
          pendingCookies.push({ name, value });
          if (opts) pendingCookieOpts.set(name, opts as Record<string, unknown>);
          return undefined;
        },
      } as CookieWriter,
    });

    const { error } = await auth.signOut();
    if (error) {
      console.error("[auth/logout] signOut failed:", error);
      return NextResponse.json(
        { success: false, error: "Failed to sign out." },
        { status: 500 },
      );
    }

    // Apply cleared cookies to the response
    const response = NextResponse.json({ success: true });
    for (const { name, value } of pendingCookies) {
      const opts = pendingCookieOpts.get(name);
      response.cookies.set(name, value, opts as Parameters<typeof response.cookies.set>[2]);
    }
    // Clear role cookie so the proxy stops redirecting to dashboards on next visit
    response.cookies.set("user_role", "", { path: "/", maxAge: 0 });
    return response;
  } catch (err) {
    console.error("[auth/logout]", err);
    return NextResponse.json(
      { success: false, error: "Something went wrong." },
      { status: 500 },
    );
  }
}
