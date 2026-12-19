# Supabase Data Storage Integration

This page demonstrates how to integrate Supabase data storage into a VitePress docs site,
enabling read/write operations from any page or component.

## 1. Prerequisites

Ensure your `.env` file (at the repo root) contains the Supabase environment variables.
The `.env` file is gitignored and will never be committed or pushed.

```
# For VitePress/Vite, client-visible vars must start with VITE_
VITE_SUPABASE_URL="https://YOUR-SUPPABASE-PROJECT.supabase.co"
VITE_SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."

# NEXT_PUBLIC_* vars are also checked by the code for compatibility,
# but Vite only exposes VITE_* to client code by default.
```

> **Note**: Vite exposes `NEXT_PUBLIC_` vars to client code as `import.meta.env.VAR_NAME`
> (the prefix is stripped automatically). The real values are read from `.env` at build time
> and are never present in the source code or committed to git.

## 2. Client-Only Vue Component

A client-only component is available at `/.vitepress/components/SupabaseData.vue`.
It is marked `client: "only"` in its frontmatter so it does not render on the server
and avoids SSR-related errors with the Supabase JS client.

**Component path**: `/.vitepress/components/SupabaseData.vue`

The component provides:

- A textarea to input a new phrase
- A "Store Phrase" button that writes to the `phrases` table
- A list of previously stored phrases fetched from Supabase
- Status messages for success/failure

### Using the component in a VitePress markdown page

```md
::: SupabaseData
:::
```

The `client: "only"` frontmatter in the component ensures it only runs in the browser.
No additional import is needed — VitePress resolves `.vitepress/components/` automatically.

## 3. Using Storage Functions Directly

If you need to use Supabase operations directly in a Vue component or markdown,
import the client from `@supabase/supabase-js` and read from `import.meta.env`:

```vue
<script setup>
import { createClient } from '@supabase/supabase-js'

// Read from import.meta.env — Vite injects VITE_* vars from .env at build time.
// Fallback values ensure the build doesn't break without .env.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://YOUR-SUPABASE-PROJECT.supabase.co'
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.SUPABASE_ANON_KEY ||
  'your-anon-key-here'

const supabase = createClient(supabaseUrl, supabaseAnonKey)

async function storePhrase(content) {
  const { error } = await supabase
    .from('phrases')
    .insert([{ content, created_at: new Date().toISOString() }])

  if (error) console.error('Storage error:', error)
  else console.log('Phrase stored!')
}

async function fetchPhrases() {
  const { data, error } = await supabase
    .from('phrases')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) console.error('Fetch error:', error)
  else console.log('Phrases:', data)
}
</script>
```

> **Important**: Always use `import.meta.env` with fallback defaults so the build
> succeeds even when `.env` is absent. The `SupabaseData.vue` component demonstrates
> this pattern with safe placeholder fallbacks.

## 4. How It Works from Any Page

1. The `SupabaseData.vue` component is placed in `/.vitepress/components/`,
   making it globally available in your VitePress site.
2. Add `::: SupabaseData :::` to any markdown page to embed the UI.
3. Or import the Supabase client directly in any `.vue` file or markdown
   using `import.meta.env` variables — the same pattern works site-wide.
4. Because the component is `client: "only"`, it automatically defers to the
   browser and will not attempt SSR, avoiding any credential exposure on the server.

## 5. Development

```bash
# Start dev server
pnpm docs:dev

# Build for production
pnpm docs:build
```

The build will succeed without `.env` present thanks to the fallback values in
the component. When `.env` is present, the real Supabase URL and anon key are
injected via `import.meta.env` at build time.