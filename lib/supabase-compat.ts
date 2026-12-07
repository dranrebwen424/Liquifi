import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServer } from "@/lib/supabase-server";

type Bucket = {
  upload(
    key: string,
    file: File | Blob,
  ): Promise<{ data: { url: string; key: string } | null; error: unknown }>;
  remove(key: string): Promise<{ error: unknown }>;
  download(key: string): Promise<{ data: Blob | null; error: unknown }>;
  getPublicUrl(key: string): { data: { publicUrl: string } };
};

function bucket(client: SupabaseClient, name: string): Bucket {
  return {
    async upload(key, file) {
      const { error } = await client.storage.from(name).upload(key, file, { upsert: false });
      if (error) return { data: null, error };
      const { data } = client.storage.from(name).getPublicUrl(key);
      return { data: { url: data.publicUrl, key }, error: null };
    },
    async remove(key) {
      const { error } = await client.storage.from(name).remove([key]);
      return { error };
    },
    async download(key) {
      const { data, error } = await client.storage.from(name).download(key);
      return { data, error };
    },
    getPublicUrl(key) {
      const { data } = client.storage.from(name).getPublicUrl(key);
      return { data: { publicUrl: data.publicUrl } };
    },
  };
}

/**
 * Temporary compatibility shape for the InsForge call sites during migration.
 * Database queries use Supabase directly; storage is normalized because the two
 * SDKs differ on upload result and remove input.
 */
export async function createSupabaseCompatServer() {
  const cookieStore = await cookies();
  const client = createSupabaseServer({
    getAll: () => cookieStore.getAll(),
    setAll: (updates) => {
      try {
        for (const { name, value, options } of updates) cookieStore.set(name, value, options);
      } catch {
        // Server Components cannot write cookies; the proxy owns refresh writes.
      }
    },
  });

  return {
    database: client,
    auth: {
      async getCurrentUser() {
        const { data, error } = await client.auth.getUser();
        return {
          data: {
            user: data.user
              ? { id: data.user.id, email: data.user.email ?? "" }
              : null,
          },
          error,
        };
      },
    },
    storage: {
      from: (name: string) => bucket(client, name),
    },
  };
}
