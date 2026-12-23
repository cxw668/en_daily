#!/usr/bin/env node
/**
 * score-reply.js
 * --------------
 * 对用户回复邮件的英文正文进行打分：
 *   1. 语言正确性（语法/拼写/用词/是否贴合场景）
 *   2. 礼貌度（语气/敬语/是否生硬冲突）
 *   3. Teams / Outlook 适配度（长度/结构/职场专业度/可读性）
 *
 * 输入：环境变量 REPLY_TEXT（或命令行参数）
 * 输出：打印打分结果，并写入 $GITHUB_STEP_SUMMARY（GitHub Actions 中可查看）
 *
 * 模型：通过 OpenRouter 调用免费的模型回退链（按顺序尝试，当前均为可用 free 端点）；
 *       若未配置 OPENROUTER_API_KEY 或所有模型调用/解析失败，则降级为本地规则打分。
 *       打分完成后将回复与打分结果写入 Supabase（失败仅告警，不影响打分输出）。
 */

import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { findLatestEmailId, listUnscoredReplies, storeReply, storeScore } from './db.js'
import { sendMail } from './mail.js'
import { markdownToHtml } from './weekly-review.js'


// 按顺序尝试的免费模型（2026-12-23 用真实打分提示词实测可返回有效 JSON，价格均为 0/0）
const DEFAULT_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'openrouter/free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
]
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions'
const REQUEST_TIMEOUT_MS = 45_000

const SYSTEM_PROMPT = `你是一位职场英语沟通教练。请对用户写的英文邮件/Teams 回复从三个维度打分（每项为 1-10 的整数）：
1. correctness（语言正确性）：语法、拼写、用词是否准确，是否贴合职场邮件/沟通场景。
2. politeness（礼貌度）：语气是否得体、有敬语、不生硬、不冒犯。
3. suitability（Teams/Outlook 适配度）：长度是否适中、结构是否清晰、是否适合在 Teams 或 Outlook 中阅读。

请只输出一个 JSON 对象，不要输出 Markdown 代码块，不要输出任何额外文字。JSON 必须严格符合以下结构：
{"correctness": number, "politeness": number, "suitability": number, "strengths": string[], "improvements": string[], "polished_version": string}

要求：
- correctness、politeness、suitability 均为 1-10 的整数。
- strengths：至少 1 条优点，用中文说明。
- improvements：至少 1 条可改进建议，用中文说明。
- polished_version：在保留原意的基础上润色后的英文版本，可直接用于 Teams / Outlook。`

/**
 * 将任意输入转换为 1-10 的整数分数；无法解析时返回 null。
 */
function clampScore(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  return Math.min(10, Math.max(1, Math.round(num)))
}

function normalizeStringArray(value, fallback) {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item ?? '').trim()).filter(Boolean)
    if (items.length > 0) return items
  } else if (typeof value === 'string' && value.trim()) {
    return [value.trim()]
  }
  return fallback
}

function extractMessageContent(data) {
  const content = data?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('')
  }
  return ''
}

function recoverScoresByRegex(text) {
  const pick = (key) => {
    const patterns = [
      new RegExp(`"${key}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`, 'i'),
      new RegExp(`\\b${key}\\b\\s*[:：=]\\s*(-?\\d+(?:\\.\\d+)?)`, 'i'),
    ]
    for (const pattern of patterns) {
      const m = text.match(pattern)
      if (m) {
        const score = clampScore(m[1])
        if (score !== null) return score
      }
    }
    return null
  }
  const correctness = pick('correctness')
  const politeness = pick('politeness')
  const suitability = pick('suitability')
  if (correctness === null || politeness === null || suitability === null) return null
  return { correctness, politeness, suitability }
}

/**
 * 解析模型返回内容。优先整体 JSON.parse，失败时尝试正则提取三项分数。
 */
function parseLlmResult(rawContent, originalReply) {
  if (typeof rawContent !== 'string' || !rawContent.trim()) return null

  const cleaned = rawContent
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim()

  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start !== -1 && end > start) {
    try {
      const obj = JSON.parse(cleaned.slice(start, end + 1))
      const correctness = clampScore(obj.correctness)
      const politeness = clampScore(obj.politeness)
      const suitability = clampScore(obj.suitability)
      if (correctness !== null && politeness !== null && suitability !== null) {
        const polished =
          typeof obj.polished_version === 'string' && obj.polished_version.trim()
            ? obj.polished_version.trim()
            : originalReply
        return {
          correctness,
          politeness,
          suitability,
          strengths: normalizeStringArray(obj.strengths, [
            '能够清楚表达回复的核心意思，基本完成了沟通目的。',
          ]),
          improvements: normalizeStringArray(obj.improvements, [
            '可以进一步提升语法准确性与职场礼貌表达。',
          ]),
          polished_version: polished,
        }
      }
    } catch {
      // JSON 解析失败，继续尝试正则提取
    }
  }

  const recovered = recoverScoresByRegex(cleaned)
  if (!recovered) return null

  return {
    ...recovered,
    strengths: ['模型返回的内容不是标准 JSON，仅提取到三项分数。'],
    improvements: ['建议结合原文自行检查语法与表达，模型输出格式异常。'],
    polished_version: originalReply,
  }
}

function resolveModelCandidates() {
  const candidates = []
  const single = (process.env.OPENROUTER_MODEL || '').trim()
  if (single) candidates.push(single)
  for (const item of (process.env.OPENROUTER_MODELS || '').split(',')) {
    const model = item.trim()
    if (model) candidates.push(model)
  }
  candidates.push(...DEFAULT_MODELS)
  return [...new Set(candidates)]
}

async function callModel({ apiKey, model, text, headers }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const res = await fetch(OPENROUTER_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
        temperature: 0.3,
        // 推理模型会先输出 reasoning，再输出最终 JSON；额度太小会把 JSON 截断
        max_tokens: 8192,
      }),
      signal: controller.signal,
    })

    if (!res.ok) {
      let detail = ''
      try {
        detail = (await res.text()).slice(0, 300)
      } catch {
        // ignore body read errors
      }
      console.warn(
        `⚠️ OpenRouter 模型 ${model} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}，尝试下一个模型。`,
      )
      return null
    }

    const data = await res.json()
    const content = extractMessageContent(data)
    const parsed = parseLlmResult(content, text)
    if (!parsed) {
      const finish = data?.choices?.[0]?.finish_reason || 'unknown'
      console.warn(
        `⚠️ 无法解析 OpenRouter 模型 ${model} 返回的打分结果（finish_reason=${finish}，返回片段：${String(content).slice(0, 120)}），尝试下一个模型。`,
      )
      return null
    }

    const resolvedModel = typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : model
    return { ...parsed, model: resolvedModel }
  } catch (err) {
    if (err?.name === 'AbortError') {
      console.warn(
        `⚠️ OpenRouter 模型 ${model} 请求超时（${REQUEST_TIMEOUT_MS / 1000} 秒），尝试下一个模型。`,
      )
    } else {
      console.warn(`⚠️ OpenRouter 模型 ${model} 请求失败：${err?.message || err}，尝试下一个模型。`)
    }
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function callOpenRouter(text) {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim()
  if (!apiKey) {
    console.warn('⚠️ 未设置 OPENROUTER_API_KEY，跳过 OpenRouter 调用，使用本地规则打分。')
    return null
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }
  const siteUrl = (process.env.OPENROUTER_SITE_URL || '').trim()
  if (siteUrl) headers['HTTP-Referer'] = siteUrl
  headers['X-Title'] = (process.env.OPENROUTER_APP_NAME || '').trim() || 'English Daily'

  // 未显式配置模型时，始终从默认回退链开始；配置了模型则放在最前面
  const models = resolveModelCandidates()
  for (const model of models) {
    const result = await callModel({ apiKey, model, text, headers })
    if (result) return result
  }

  console.warn(
    `⚠️ OpenRouter 模型全部不可用（已尝试 ${models.length} 个：${models.join(', ')}），改用本地规则打分。`,
  )
  return null
}

function heuristicScore(text) {
  const t = text.toLowerCase()
  let correctness = 5
  let politeness = 5
  let suitability = 5

  // 长度
  const len = text.trim().length
  if (len < 30) suitability -= 2
  else if (len > 500) suitability -= 1
  else suitability += 1

  // 结构：有问候、有结尾
  if (/^(dear|hi|hello|hey)\b/i.test(text.trim())) politeness += 1
  if (/\b(best regards|kind regards|sincerely|thanks|thank you|regards)\b/i.test(text)) {
    politeness += 1
  }

  // 礼貌词
  const politeWords = [
    'please',
    'thank you',
    'thanks',
    'appreciate',
    'sorry',
    'apologize',
    'would',
    'could',
    'kindly',
  ]
  const politeCount = politeWords.filter((w) => t.includes(w)).length
  politeness += Math.min(politeCount, 3)

  // 生硬/负面词
  const rudeWords = [
    'stupid',
    'idiot',
    'wrong',
    'terrible',
    'useless',
    'hate',
    'you must',
    'do it now',
  ]
  const rudeCount = rudeWords.filter((w) => t.includes(w)).length
  politeness -= Math.min(rudeCount * 2, 4)

  // 句子结构简单检查：句号/问号/感叹号数量
  const sentenceCount = (text.match(/[.!?]/g) || []).length
  if (sentenceCount < 2) correctness -= 1
  else if (sentenceCount >= 3) correctness += 1

  correctness = Math.min(Math.max(correctness, 1), 10)
  politeness = Math.min(Math.max(politeness, 1), 10)
  suitability = Math.min(Math.max(suitability, 1), 10)

  return {
    correctness,
    politeness,
    suitability,
    strengths: [
      '能够表达出回复的核心意思，基本完成了沟通目的。',
      '整体篇幅适中，适合作为日常职场沟通的回复草稿。',
    ],
    improvements: [
      '建议开头加入问候语（Dear / Hi），结尾加上 Best regards / Thanks 等结束语。',
      '多使用 please / thank you / appreciate / could you 等礼貌表达，避免直接命令式语气。',
      '注意语法与拼写，尽量用完整句子表达，并控制在 100–300 词、分段清晰。',
    ],
    polished_version: text,
  }
}

function buildFeedbackMarkdown(result, { fallback }) {
  const total = result.correctness + result.politeness + result.suitability
  const lines = []

  lines.push('## 打分结果')
  if (fallback) {
    lines.push(
      '> ⚠️ 说明：OpenRouter / 模型暂时不可用，本次为本地规则打分（local-rules），结果仅供参考。',
    )
  }
  lines.push(`- 语言正确性：${result.correctness}/10`)
  lines.push(`- 礼貌度：${result.politeness}/10`)
  lines.push(`- Teams/Outlook 适配度：${result.suitability}/10`)
  lines.push(`- 总分：${total}/30`)
  lines.push('')

  lines.push('## 优点')
  for (const item of result.strengths) lines.push(`- ${item}`)
  lines.push('')

  lines.push('## 需改进的地方')
  for (const item of result.improvements) lines.push(`- ${item}`)
  lines.push('')

  lines.push('## 润色版本（可直接用于 Teams / Outlook）')
  lines.push('```')
  lines.push(result.polished_version)
  lines.push('```')

  return lines.join('\n')
}

function buildSummary(feedbackMarkdown) {
  const lines = []
  lines.push('## 📊 邮件回复打分结果')
  lines.push('')
  lines.push(feedbackMarkdown.trim())
  lines.push('')
  lines.push('---')
  lines.push(
    `生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
  )
  lines.push('')
  return lines.join('\n')
}

async function persistResult({ replyText, result, total, feedbackMarkdown, modelUsed }) {
  try {
    const emailId = await findLatestEmailId(process.env.QQ_SMTP_TO)
    console.log(`📧 关联的最新邮件 ID：${emailId ?? '(未找到)'}`)

    const replyRow = await storeReply({
      email_id: emailId,
      reply_text: replyText,
      source: 'workflow_dispatch',
    })
    console.log(`✅ 回复已保存到 Supabase：reply_id=${replyRow?.id}`)

    const scoreRow = await storeScore({
      reply_id: replyRow.id,
      correctness: result.correctness,
      politeness: result.politeness,
      suitability: result.suitability,
      total,
      feedback_markdown: feedbackMarkdown,
      model_used: modelUsed,
    })
    console.log(`✅ 打分结果已保存到 Supabase：score_id=${scoreRow?.id}`)
  } catch (err) {
    console.warn(`⚠️ 打分已完成，但写入 Supabase 失败：${err?.message || err}`)
  }
}

/**
 * 对数据库里尚未打分的回复逐条打分，写入 scores 并回邮打分结果。
 * 由 check-replies.yml 在检测到待打分回复后触发。
 */
async function scorePendingReplies() {
  const pending = await listUnscoredReplies({ limit: 1000 })
  console.log(`📝 待打分回复：${pending.length} 条`)

  let scoredCount = 0
  let failedCount = 0
  for (const reply of pending) {
    try {
      const scored = await scoreReplyText(reply.reply_text)
      const scoreRow = await storeScore({
        reply_id: reply.id,
        correctness: scored.result.correctness,
        politeness: scored.result.politeness,
        suitability: scored.result.suitability,
        total: scored.total,
        feedback_markdown: scored.feedbackMarkdown,
        model_used: scored.modelUsed,
      })
      console.log(
        `✅ 打分完成：reply_id=${reply.id} score_id=${scoreRow.id} model=${scored.modelUsed} total=${scored.total}/30`,
      )
      scoredCount += 1

      try {
        await sendMail({
          subject: `📊 English Daily 打分结果：${scored.total}/30`,
          text: scored.feedbackMarkdown,
          html: markdownToHtml(scored.feedbackMarkdown),
        })
        console.log(`✅ 打分结果邮件已发送（reply_id=${reply.id}）`)
      } catch (err) {
        console.warn(`⚠️ 打分结果邮件发送失败（分数已存入 Supabase）：${err?.message || err}`)
      }
    } catch (err) {
      failedCount += 1
      console.error(`❌ 处理待打分回复失败（reply_id=${reply.id}）：${err?.message || err}`)
    }
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    fs.appendFileSync(
      summaryPath,
      `## 📝 待打分回复处理\n\n- 待打分：${pending.length}\n- 成功：${scoredCount}\n- 失败：${failedCount}\n`,
    )
  }

  if (failedCount > 0) process.exit(1)
}

/**
 * 对一段英文回复打分，返回结构化结果与 Markdown 反馈。
 * 供 CLI（score-reply.js）与 IMAP 自动收信（check-replies.js）复用。
 *
 * @param {string} replyText
 * @returns {Promise<{ result: any, total: number, feedbackMarkdown: string, summaryMarkdown: string, modelUsed: string, fallback: boolean }>}
 */
export async function scoreReplyText(replyText) {
  const llmResult = await callOpenRouter(replyText)

  let result
  let fallback
  let modelUsed
  if (llmResult) {
    result = llmResult
    fallback = false
    modelUsed = llmResult.model
  } else {
    fallback = true
    result = heuristicScore(replyText)
    modelUsed = 'local-rules'
  }

  const total = result.correctness + result.politeness + result.suitability
  const feedbackMarkdown = buildFeedbackMarkdown(result, { fallback })
  const summaryMarkdown = buildSummary(feedbackMarkdown)

  return { result, total, feedbackMarkdown, summaryMarkdown, modelUsed, fallback }
}

async function main() {
  const pendingOnly =
    process.argv.includes('--pending') || (process.env.SCORE_PENDING || '').trim() === '1'
  if (pendingOnly) {
    await scorePendingReplies()
    return
  }

  const reply = (process.env.REPLY_TEXT || '').trim() || process.argv.slice(2).join(' ').trim()
  if (!reply) {
    console.error('❌ 缺少回复正文：请设置 REPLY_TEXT 环境变量，或作为参数传入')
    console.error('   示例：node scripts/score-reply.js "Dear Manager, ..."')
    process.exit(1)
  }

  const scored = await scoreReplyText(reply)

  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    fs.appendFileSync(summaryPath, scored.summaryMarkdown)
    console.log(`✅ 打分结果已写入 GITHUB_STEP_SUMMARY：${summaryPath}`)
  } else {
    console.log(scored.summaryMarkdown)
  }

  console.log('──── 原文 ────')
  console.log(reply)
  console.log('──── ──── ────')

  await persistResult({
    replyText: reply,
    result: scored.result,
    total: scored.total,
    feedbackMarkdown: scored.feedbackMarkdown,
    modelUsed: scored.modelUsed,
  })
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
    console.error('❌ 打分失败：', err?.message || err)
    process.exit(1)
  })
}