#!/usr/bin/env node
/**
 * Supabase client singleton (lazy).
 *
 * Reads from environment variables:
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * The client is created on first use inside getSupabase(), so importing this
 * module never throws when the database env vars are absent. This lets
 * scripts that talk to Supabase degrade gracefully when DB storage is not
 * configured.
 *
 * @typedef {import('@supabase/supabase-js').SupabaseClient} SupabaseClient
 */

import { createClient } from '@supabase/supabase-js'

/** @type {SupabaseClient | null} */
let cachedClient = null

/**
 * Returns a cached Supabase client using the service role key.
 * Throws a clear error listing missing env vars if not configured.
 *
 * @returns {SupabaseClient}
 */
export function getSupabase() {
  if (cachedClient) return cachedClient

  const missing = []
  if (!process.env.SUPABASE_URL) missing.push('SUPABASE_URL')
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY')

  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase environment variable(s): ${missing.join(', ')}. ` +
        'Set them in your environment (or GitHub Actions repository variables) before using database storage.'
    )
  }

  cachedClient = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  )

  return cachedClient
}

/**
 * Lazily-evaluated Supabase client proxy kept for backwards compatibility
 * with scripts that do `import { supabase } from './supabase.js'`.
 * Any property access triggers getSupabase(), so importing this module still
 * never throws at import time.
 *
 * @type {SupabaseClient}
 */
export const supabase = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getSupabase()
      const value = Reflect.get(client, prop, client)
      return typeof value === 'function' ? value.bind(client) : value
    },
  }
)

export default getSupabase