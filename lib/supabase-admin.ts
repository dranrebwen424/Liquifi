import { createClient } from "@supabase/supabase-js";

export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("Supabase admin credentials are not configured.");
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Returns null when no admin key is configured. */
export async function supabaseEmailExists(email: string): Promise<boolean | null> {
  if (!process.env.SUPABASE_SECRET_KEY) return null;
  const admin = createSupabaseAdmin();
  const target = email.trim().toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    if (data.users.some((user) => user.email?.toLowerCase() === target)) return true;
    if (data.users.length < 1000) return false;
  }
  return false;
}

export async function supabaseDepartmentByCode(code: string) {
  const admin = createSupabaseAdmin();
  const { data, error } = await admin
    .from("departments")
    .select("id, code, is_active")
    .eq("code", code)
    .maybeSingle();
  if (error) throw error;
  return data;
}
