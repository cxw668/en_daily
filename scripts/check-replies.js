#!/usr/bin/env node
/**
 * check-replies.js
 * ----------------
 * 通过 IMAP 回溯最近 7 天的 QQ 邮箱邮件（不限于未读），识别其中的练习回复：
 *   1. 识别回复（主题含 English Daily 且为 Re:/回复:，或 In-Reply-To 命中已发邮件）
 *   2. 清理引用的原邮件内容，只保留用户新写的英文正文
 *   3. 复用 score-reply.js 的打分逻辑（OpenRouter，失败降级本地规则）
 *   4. 写入 Supabase user_replies（source='imap'，用 source_message_id 去重）与 scores
 *   5. 把打分结果邮件发回给用户，并将该邮件标记为已读
 *
 * 需要环境变量：
 *   QQ_SMTP_USER / QQ_SMTP_PASS（与发信共用，授权码需开启 IMAP 服务）
 *   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
 *   OPENROUTER_API_KEY / OPENROUTER_MODEL（可选）
 *   QQ_IMAP_HOST（可选，默认 imap.qq.com）
 *   QQ_IMAP_PORT（可选，默认 993）
 */

import { pathToFileURL } from 'node:url'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { scoreReplyText } from './score-reply.js'
import {
  findEmailIdByMessageId,
  findLatestEmailId,
  findReplyBySourceMessageId,
  storeReply,
  storeScore,
} from './db.js'
import { sendMail } from './mail.js'
import { markdownToHtml } from './weekly-review.js'

const LOOKBACK_DAYS = 7

function htmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

/**
 * 去掉回复中引用的原始邮件与历史引用行，仅保留用户新写的内容。
 *
 * @param {string} raw
 * @returns {string}
 */
export function cleanReplyText(raw) {
  if (!raw) return ''
  const lines = String(raw).replace(/\r\n?/g, '\n').split('\n')
  const stopPatterns = [
    /^on\s.+(wrote|写道)[:：]?\s*$/i,
    /^在\s.+写道[:：]?\s*$/,
    /^-{2,}\s*原始邮件\s*-{2,}\s*$/,
    /^-{2,}\s*original message\s*-{2,}\s*$/i,
    /^发件人[:：]/,
    /^from:\s+\S+@\S+/i,
  ]
  const kept = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (stopPatterns.some((re) => re.test(trimmed))) break
    if (/^\s*>/.test(line)) continue
    kept.push(line)
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function isDailyReply(subject, hasInReplyTo) {
  const s = String(subject || '').trim()
  if (!/english\s*daily/i.test(s)) return false
  return /^(re|回复|答复)\s*[:：]/i.test(s) || hasInReplyTo
}

function headerMessageIds(parsed) {
  const ids = []
  const add = (value) => {
    if (Array.isArray(value)) {
      value.forEach(add)
      return
    }
    if (typeof value !== 'string') return
    for (const part of value.split(/\s+/)) {
      const id = part.trim()
      if (id && !ids.includes(id)) ids.push(id)
    }
  }
  add(parsed.inReplyTo)
  add(parsed.references)
  return ids
}

async function findEmailIdFromHeaders(parsed) {
  for (const id of headerMessageIds(parsed)) {
    try {
      const emailId = await findEmailIdByMessageId(id)
      if (emailId) return emailId
    } catch (err) {
      console.warn(`⚠️ 按 Message-ID 查询邮件失败（${id}）：${err?.message || err}`)
    }
  }
  return null
}

async function resolveEmailId(parsed) {
  const matched = await findEmailIdFromHeaders(parsed)
  if (matched) return matched
  try {
    return await findLatestEmailId(process.env.QQ_SMTP_TO)
  } catch (err) {
    console.warn(`⚠️ 查询最新邮件失败：${err?.message || err}`)
    return null
  }
}

/**
 * 处理一封已解析的回复邮件：去重、打分、入库、回邮。
 * 返回 'processed' | 'duplicate' | 'skipped'。
 */
async function processMessage(parsed) {
  const subject = parsed.subject || ''
  const inReplyTo = parsed.inReplyTo || ''
  const matchedEmailId = await findEmailIdFromHeaders(parsed)

  // 识别方式：主题为 Re:/回复: English Daily，或 In-Reply-To/References 命中已发练习邮件
  if (!matchedEmailId && !isDailyReply(subject, Boolean(inReplyTo))) return 'skipped'

  const rawText = parsed.text || (parsed.html ? htmlToText(parsed.html) : '')
  const replyText = cleanReplyText(rawText)
  if (replyText.length < 10) return 'skipped'

  const sourceMessageId = parsed.messageId || `no-message-id-${Date.now()}`

  const existingReplyId = await findReplyBySourceMessageId(sourceMessageId)
  if (existingReplyId) {
    console.log(`↩️ 已处理过该回复（reply_id=${existingReplyId}），跳过：${subject}`)
    return 'duplicate'
  }

  const emailId = matchedEmailId || (await resolveEmailId(parsed))
  const scored = await scoreReplyText(replyText)

  const replyRow = await storeReply({
    email_id: emailId,
    reply_text: replyText,
    source: 'imap',
    source_message_id: sourceMessageId,
  })
  console.log(`✅ 回复已保存到 Supabase：reply_id=${replyRow.id}，关联邮件=${emailId ?? '(无)'}`)

  const scoreRow = await storeScore({
    reply_id: replyRow.id,
    correctness: scored.result.correctness,
    politeness: scored.result.politeness,
    suitability: scored.result.suitability,
    total: scored.total,
    feedback_markdown: scored.feedbackMarkdown,
    model_used: scored.modelUsed,
  })
  console.log(`✅ 打分结果已保存到 Supabase：score_id=${scoreRow.id}（${scored.modelUsed}）`)

  try {
    await sendMail({
      subject: `📊 English Daily 打分结果：${scored.total}/30`,
      text: scored.feedbackMarkdown,
      html: markdownToHtml(scored.feedbackMarkdown),
    })
    console.log('✅ 打分结果邮件已发送')
  } catch (err) {
    console.warn(`⚠️ 打分结果邮件发送失败（分数已存入 Supabase）：${err?.message || err}`)
  }

  return 'processed'
}

function getImapConfig() {
  const user = process.env.QQ_IMAP_USER || process.env.QQ_SMTP_USER
  const pass = process.env.QQ_IMAP_PASS || process.env.QQ_SMTP_PASS
  if (!user || !pass) {
    throw new Error('缺少 QQ_IMAP_USER/QQ_SMTP_USER 或 QQ_IMAP_PASS/QQ_SMTP_PASS，无法连接 IMAP')
  }
  return {
    host: process.env.QQ_IMAP_HOST || 'imap.qq.com',
    port: Number(process.env.QQ_IMAP_PORT || 993),
    secure: true,
    auth: { user, pass },
    logger: false,
  }
}

async function main() {
  const client = new ImapFlow(getImapConfig())
  const results = { processed: 0, duplicate: 0, skipped: 0, failed: 0 }

  await client.connect()
  console.log('📬 已连接 IMAP 邮箱，开始回溯最近 7 天的回复邮件…')

  const lock = await client.getMailboxLock('INBOX')
  try {
    const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
    // 不限定未读：即使回复已被打开，也能补打分；重复邮件由 source_message_id 去重
    const uids = await client.search({ since }, { uid: true })
    console.log(`🔎 最近 ${LOOKBACK_DAYS} 天邮件：${uids.length} 封（已读未读都检查）`)

    for (const uid of uids) {
      let message
      try {
        message = await client.fetchOne(uid, { uid: true, source: true }, { uid: true })
      } catch (err) {
        console.error(`❌ 读取 UID=${uid} 失败：${err?.message || err}`)
        results.failed += 1
        continue
      }
      if (!message || !message.source) continue

      try {
        const parsed = await simpleParser(message.source)
        const outcome = await processMessage(parsed)
        results[outcome] += 1
        if (outcome === 'processed' || outcome === 'duplicate') {
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true })
        }
      } catch (err) {
        console.error(`❌ 处理 UID=${uid} 失败：${err?.message || err}`)
        results.failed += 1
      }
    }
  } finally {
    lock.release()
    await client.logout()
  }

  console.log(
    `📊 检查完成：processed=${results.processed} duplicate=${results.duplicate} skipped=${results.skipped} failed=${results.failed}`,
  )

  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    const fs = await import('node:fs')
    fs.appendFileSync(
      summaryPath,
      `## 📬 回复邮件检查\n\n- 已打分：${results.processed}\n- 重复跳过：${results.duplicate}\n- 非回复跳过：${results.skipped}\n- 失败：${results.failed}\n`,
    )
  }

  if (results.failed > 0) process.exit(1)
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false
  try {
    return import.meta.url === pathToFileURL(process.argv[1]).href
  } catch {
    return false
  }
})()

if (isDirectRun) {
  main().catch((err) => {
    console.error(`❌ 检查回复邮件失败：${err?.message || err}`)
    process.exit(1)
  })
}
