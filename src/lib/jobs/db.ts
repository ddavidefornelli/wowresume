import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Server-only Supabase client with the secret key. The jobs tables have RLS on and no policies. */
export function adminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}
