import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";

export function createSupabaseServer(
  cookies: CookieMethodsServer,
  cookieOptions?: Parameters<typeof createServerClient>[2]["cookieOptions"],
): ReturnType<typeof createServerClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith("sb_publishable_")) {
    throw new Error("Supabase URL and publishable key are required.");
  }
  return createServerClient(url, key, { cookies, cookieOptions });
}
