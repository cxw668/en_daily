import { createClient } from "@supabase/supabase-js"

// Environment variables are accessed via import.meta.env
// NEXT_PUBLIC_SUPABASE_URL and SUPABASE_ANON_KEY are expected to be set

// Fallback singleton pattern: lazily create and cache the client
let supabaseClient: ReturnType<typeof createClient> | null = null

/**
 * Creates a Supabase client instance with a fallback singleton pattern.
 * The client is created once and cached for subsequent calls.
 */
export function getSupabaseClient() {
  if (!supabaseClient) {
    const url = import.meta.env.NEXT_PUBLIC_SUPABASE_URL
    const key = import.meta.env.SUPABASE_ANON_KEY

    if (!url || !key) {
      throw new Error(
        "Missing Supabase environment variables. Please set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_ANON_KEY."
      )
    }

    supabaseClient = createClient(url, key, {
      // Disable auto Refresh Token in browser environments since we're using
      // import.meta.env which is ESM-only and typically runs in VitePress/SSR contexts
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  }

  return supabaseClient
}

/**
 * Pre-export a default client instance for direct import use.
 * Lazily initialized on first access so the module loads without throwing
 * when env vars are absent (e.g. builds without .env).
 */
let _supabase: ReturnType<typeof createClient> | null = null
export const supabase = new Proxy({}, {
  get(_, prop) {
    if (!_supabase) _supabase = getSupabaseClient()
    return _supabase[prop as keyof ReturnType<typeof createClient>]
  },
})

export default getSupabaseClient