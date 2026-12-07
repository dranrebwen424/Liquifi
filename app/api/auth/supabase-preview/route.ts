import type { CookieMethodsServer } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, clearRateLimit, EMAIL_LIMIT, recordFailure } from "@/lib/rate-limit";
import { createSupabaseServer } from "@/lib/supabase-server";

const path = "/api/auth/supabase-preview";
const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
});

function json(body: object, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function handle(request: NextRequest): Promise<NextResponse> {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.LIQUIFI_SUPABASE_AUTH_PREVIEW !== "1" ||
    !["localhost", "127.0.0.1"].includes(request.nextUrl.hostname)
  ) {
    return json({ success: false }, 404);
  }
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    try {
      const source = new URL(origin ?? "");
      if (
        !["localhost", "127.0.0.1"].includes(source.hostname) ||
        source.port !== request.nextUrl.port
      ) {
        return json({ success: false }, 403);
      }
    } catch {
      return json({ success: false }, 403);
    }
  }

  try {
    const pending = new Map<string, Parameters<NonNullable<CookieMethodsServer["setAll"]>>[0][number]>();
    const supabase = createSupabaseServer({
      getAll: () => request.cookies.getAll(),
      setAll: (updates) => {
        for (const cookie of updates) pending.set(cookie.name, cookie);
      },
    }, { name: "liquifi-supabase-preview", path, httpOnly: true, sameSite: "lax" });
    const respond = (body: object): NextResponse => {
      const response = json(body);
      for (const { name, value, options } of pending.values()) {
        response.cookies.set(name, value, options);
      }
      return response;
    };

    if (request.method === "DELETE") {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      return error ? json({ success: false }, 503) : respond({ success: true });
    }

    let userId: string;
    if (request.method === "POST") {
      const input = credentials.safeParse(await request.json().catch(() => null));
      if (!input.success) return json({ success: false }, 400);
      const key = `supabase-preview:${input.data.email.toLowerCase()}`;
      if (checkRateLimit(key).blocked) return json({ success: false }, 429);
      const { data, error } = await supabase.auth.signInWithPassword(input.data);
      if (error || !data.user) {
        if (error?.status === 429) return json({ success: false }, 429);
        if (error?.code !== "invalid_credentials") return json({ success: false }, 503);
        recordFailure(key, EMAIL_LIMIT);
        return json({ success: false }, checkRateLimit(key).blocked ? 429 : 401);
      }
      clearRateLimit(key);
      userId = data.user.id;
    } else {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return json({ success: false }, 401);
      userId = data.user.id;
    }

    const { data: profile, error } = await supabase.from("users")
      .select("role, account_status").eq("id", userId).maybeSingle();
    if (error) return json({ success: false }, 503);
    if (profile?.account_status !== "active" || !["admin", "adviser", "treasurer"].includes(profile.role)) {
      // Do not publish an issued or refreshed session when the profile check denies access.
      await supabase.auth.signOut({ scope: "local" });
      return json({ success: false }, 403);
    }
    return respond({ success: true, role: profile.role });
  } catch {
    return json({ success: false }, 503);
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
