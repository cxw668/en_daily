---
client: "only"
---
<template>
  <div class="supabase-data-demo">
    <h3>Supabase Data Storage Demo</h3>

    <!-- Write data section -->
    <section>
      <h4>Store a Phrase</h4>
      <textarea
        v-model="newPost"
        placeholder="Enter a phrase to store (e.g. 'I'm on it.')"
        rows="2"
      ></textarea>
      <button @click="writeData" :disabled="isWriting" class="btn-primary">
        {{ isWriting ? 'Saving…' : 'Store Phrase' }}
      </button>
    </section>

    <!-- Read data section -->
    <section>
      <h4>Stored Phrases</h4>
      <ul>
        <li v-for="(phrase, index) in storedPhrases" :key="index">
          {{ phrase.content }} — {{ phrase.created_at }}
        </li>
        <li v-if="storedPhrases.length === 0">No phrases stored yet.</li>
      </ul>
    </section>

    <!-- Status -->
    <section v-if="statusMessage" class="status">
      {{ statusMessage }}
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { createClient } from '@supabase/supabase-js'

// Use import.meta.env with fallbacks so the build doesn't break without .env.
// Vite/VitePress only exposes VITE_* prefixed vars to client code. Check both
// VITE_ and NEXT_PUBLIC_ prefixes so it works regardless of .env naming.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://your-supabase-instance.supabase.co'
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.SUPABASE_ANON_KEY ||
  'your-anon-key-here'

// Create Supabase client using env vars with fallbacks
const supabase = createClient(supabaseUrl, supabaseAnonKey)

// State
const newPost = ref('')
const storedPhrases = ref([])
const statusMessage = ref('')
const isWriting = ref(false)

async function fetchPhrases() {
  try {
    const { data, error } = await supabase.from('phrases').select('*').order('created_at', { ascending: false })

    if (error) throw error
    storedPhrases.value = data || []
  } catch (err) {
    statusMessage.value = `Error: ${
      err instanceof Error ? err.message : 'Unknown error'
    }`
    console.error('Supabase fetch error:', err)
  }
}

async function writeData() {
  if (!newPost.value.trim() || isWriting.value) return

  isWriting.value = true
  statusMessage.value = ''

  try {
    const { error } = await supabase.from('phrases').insert([
      { content: newPost.value.trim(), created_at: new Date().toISOString() }
    ])

    if (error) throw error

    statusMessage.value = '✅ Phrase stored successfully!'
    newPost.value = ''
    await fetchPhrases()
  } catch (err) {
    statusMessage.value = `❌ Failed to store: ${
      err instanceof Error ? err.message : 'Unknown error'
    }`
    console.error('Supabase insert error:', err)
  } finally {
    isWriting.value = false
  }
}

// Initial load
onMounted(fetchPhrases)
</script>

<style scoped>
.supabase-data-demo {
  max-width: 600px;
  margin: 0 auto;
  padding: 20px;
  font-family: system-ui, sans-serif;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
}

.supabase-data-demo h3 {
  margin-top: 0;
  margin-bottom: 20px;
  color: #1f2937;
}

.supabase-data-demo h4 {
  margin-top: 20px;
  margin-bottom: 8px;
  color: #4b5563;
  font-size: 14px;
}

.supabase-data-demo textarea {
  width: 100%;
  padding: 8px;
  margin-bottom: 10px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  box-sizing: border-box;
  font-size: 14px;
}

.supabase-data-demo button {
  padding: 8px 16px;
  background-color: #3b82f6;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  transition: background-color 0.2s;
}

.supabase-data-demo button:hover:not(:disabled) {
  background-color: #2563eb;
}

.supabase-data-demo button:disabled {
  background-color: #9ca3af;
  cursor: not-allowed;
}

.supabase-data-demo .status {
  margin-top: 15px;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 14px;
  font-weight: 500;
}

.supabase-data-demo .status.positive {
  background-color: #d1fae5;
  color: #059669;
}

.supabase-data-demo .status.negative {
  background-color: #fecaca;
  color: #dc2626;
}

.supabase-data-demo ul {
  list-style: none;
  padding: 0;
  margin: 15px 0;
}

.supabase-data-demo li {
  padding: 8px 12px;
  margin: 4px 0;
  background-color: #f8f9fa;
  border-radius: 4px;
  border-left: 3px solid #3b82f6;
  font-size: 14px;
  transition: background-color 0.15s;
}

.supabase-data-demo li:hover {
  background-color: #f1f5f9;
}

.supabase-data-demo li:last-child {
  margin-bottom: 0;
}
</style>