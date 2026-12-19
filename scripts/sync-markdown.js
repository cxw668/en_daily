#!/usr/bin/env node
/**
 * Sync markdown files from 01/ to docs/
 * Run this after updating markdown files in 01/
 */

import fs from 'fs'
import path from 'path'

const SOURCE_DIR = path.resolve('01')
const TARGET_DIR = path.resolve('docs')

// Files to exclude from sync (config files, etc.)
const EXCLUDE = ['.vitepress', 'public', 'index.md']

function sync() {
  console.log('🔄 Syncing markdown files from 01/ to docs/...')

  if (!fs.existsSync(SOURCE_DIR)) {
    console.error(`❌ Source directory not found: ${SOURCE_DIR}`)
    process.exit(1)
  }

  if (!fs.existsSync(TARGET_DIR)) {
    fs.mkdirSync(TARGET_DIR, { recursive: true })
  }

  const files = fs.readdirSync(SOURCE_DIR)
  let copied = 0
  let skipped = 0

  for (const file of files) {
    const sourcePath = path.join(SOURCE_DIR, file)
    const targetPath = path.join(TARGET_DIR, file)

    // Skip directories and excluded files
    if (fs.statSync(sourcePath).isDirectory()) {
      continue
    }
    if (EXCLUDE.includes(file)) {
      skipped++
      continue
    }
    // Only sync .md files
    if (!file.endsWith('.md')) {
      skipped++
      continue
    }

    try {
      fs.copyFileSync(sourcePath, targetPath)
      console.log(`  ✓ ${file}`)
      copied++
    } catch (err) {
      console.error(`  ✗ ${file}: ${err.message}`)
    }
  }

  console.log(`\n✅ Sync complete: ${copied} files copied, ${skipped} skipped`)
}

sync()