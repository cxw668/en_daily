#!/usr/bin/env node
/**
 * weekly-review.js
 * ----------------
 * 对上一周（周一至周日，北京时间 Asia/Shanghai）的数据进行回顾：
 *   1. 计算上一周的时间范围（不依赖任何日期库，固定 UTC+8）
 *   2. 从 Supabase 读取周统计（getWeeklyStats）
 *   3. 生成中文 Markdown 总结
 *   4. 写入 Supabase weekly_reviews（createWeeklyReview，按 week_start upsert）
 *   5. 输出到控制台 / GITHUB_STEP_SUMMARY，并通过邮件发送回顾
 *
 * 通常由 GitHub Actions 每周一北京时间 08:15（UTC 00:15）触发。
 */

import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { getWeeklyStats, createWeeklyReview } from './db.js'
import { sendMail } from './mail.js'

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function formatUtcDate(date) {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 计算「上一周」（周一 00:00:00.000 至周日 23:59:59.999，北京时间 UTC+8）的范围。
 *
 * 实现方式：把当前时间加上 8 小时，再用 UTC getter 读取，即得到北京时间的年月日与星期，
 * 因此不受运行机器本地时区影响。
 *
 * @param {Date} [now]
 * @returns {{ weekStartDate: string, weekEndDate: string, weekStartIso: string, weekEndIso: string }}
 */
export function getPreviousWeekRange(now = new Date()) {
  const beijingNow = new Date(now.getTime() + BEIJING_OFFSET_MS)
  const year = beijingNow.getUTCFullYear()
  const month = beijingNow.getUTCMonth()
  const day = beijingNow.getUTCDate()
  // 周一 = 1 ... 周六 = 6，周日 = 7
  const weekday = beijingNow.getUTCDay() === 0 ? 7 : beijingNow.getUTCDay()

  // 注意：这里的 ms 是「加上 8 小时后的 UTC 时间」，只用日期部分计算即可保持一致性
  const currentMondayMs = Date.UTC(year, month, day) - (weekday - 1) * DAY_MS
  const prevMondayMs = currentMondayMs - 7 * DAY_MS
  const prevSundayMs = currentMondayMs - DAY_MS

  const weekStartDate = formatUtcDate(new Date(prevMondayMs))
  const weekEndDate = formatUtcDate(new Date(prevSundayMs))

  return {
    weekStartDate,
    weekEndDate,
    weekStartIso: `${weekStartDate}T00:00:00.000+08:00`,
    weekEndIso: `${weekEndDate}T23:59:59.999+08:00`,
  }
}

function toNumber(value) {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

function formatAvg(value) {
  return toNumber(value).toFixed(1)
}

function trendLabel(value) {
  const num = toNumber(value)
  if (num >= 7) return '良好'
  if (num >= 5) return '一般'
  return '需改进'
}

const DIMENSIONS = [
  {
    key: 'correctness',
    label: '语言正确性',
    tips: [
      '复习语法与常用句型（时态、主谓一致、介词搭配），发送前通读一遍检查拼写与用词。',
      '把本周回复里的错误表达整理成小笔记，下次写邮件时主动套用正确句式。',
    ],
  },
  {
    key: 'politeness',
    label: '礼貌度',
    tips: [
      '注意问候与结尾：开头用 Dear / Hi，结尾加上 Best regards / Thanks 等结束语。',
      '多用委婉表达（could you / would you mind / I would appreciate it if），避免直接命令式语气。',
    ],
  },
  {
    key: 'suitability',
    label: 'Teams/Outlook 适配度',
    tips: [
      '控制长度和分段：一封邮件聚焦一个主题，100–200 词为宜，超过 3 段时用短段落或要点列出。',
      '开头先说明目的（I am writing to...），结尾明确下一步行动，让读者一眼抓住重点。',
    ],
  },
]

export function buildSummaryMarkdown(range, stats) {
  const { weekStartDate, weekEndDate } = range
  const safeStats = stats || {}

  const emailsSentCount = toNumber(safeStats.emailsSentCount)
  const repliesReceivedCount = toNumber(safeStats.repliesReceivedCount)
  const avgCorrectness = toNumber(safeStats.avgCorrectness)
  const avgPoliteness = toNumber(safeStats.avgPoliteness)
  const avgSuitability = toNumber(safeStats.avgSuitability)
  const totalScores = toNumber(safeStats.totalScores)
  const hasScores = totalScores > 0

  const lines = []

  lines.push(`# Weekly Review: ${weekStartDate} ~ ${weekEndDate}`)
  lines.push('')

  lines.push('## 摘要')
  lines.push(`- 当周邮件总数：${emailsSentCount} 封`)
  lines.push(`- 当周回复总数：${repliesReceivedCount} 条`)
  lines.push(`- 平均正确性：${formatAvg(avgCorrectness)}/10`)
  lines.push(`- 平均礼貌度：${formatAvg(avgPoliteness)}/10`)
  lines.push(`- 平均适配度：${formatAvg(avgSuitability)}/10`)
  lines.push(`- 打分次数：${totalScores} 次`)
  lines.push('')

  lines.push('## 趋势评价')
  if (!hasScores) {
    lines.push('- 本周暂无打分数据。')
  } else {
    lines.push(`- 语言正确性：${formatAvg(avgCorrectness)}/10 —— ${trendLabel(avgCorrectness)}`)
    lines.push(`- 礼貌度：${formatAvg(avgPoliteness)}/10 —— ${trendLabel(avgPoliteness)}`)
    lines.push(`- Teams/Outlook 适配度：${formatAvg(avgSuitability)}/10 —— ${trendLabel(avgSuitability)}`)
  }
  lines.push('')

  lines.push('## 建议')
  if (!hasScores) {
    lines.push('- 本周还没有打分记录，下周收到练习邮件后记得回复英文答案并运行打分工作流。')
    lines.push('- 可以先从每天 3–5 句话的简短回复开始，坚持输出再逐步提升表达。')
  } else {
    const dims = DIMENSIONS.map((dim) => ({
      ...dim,
      avg: dim.key === 'correctness' ? avgCorrectness : dim.key === 'politeness' ? avgPoliteness : avgSuitability,
    }))
    const weakestAvg = Math.min(...dims.map((d) => d.avg))
    const weakestDims = dims.filter((d) => d.avg === weakestAvg)

    lines.push(
      `- 本周最需要提升的维度：${weakestDims
        .map((d) => `${d.label}（${formatAvg(d.avg)}/10）`)
        .join('、')}。`,
    )
    for (const dim of weakestDims) {
      for (const tip of dim.tips) lines.push(`- ${tip}`)
    }
    if (weakestAvg >= 7) {
      lines.push('- 整体表现良好，下周可以尝试更有挑战性的场景（如婉拒、催进度、道歉与补救），保持稳定输出。')
    }
  }

  return lines.join('\n')
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function markdownToHtml(markdown) {
  const lines = String(markdown || '').split(/\r?\n/)
  const body = []
  let inList = false

  const closeList = () => {
    if (inList) {
      body.push('</ul>')
      inList = false
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) {
      closeList()
      continue
    }
    if (line.startsWith('## ')) {
      closeList()
      body.push(`<h2>${escapeHtml(line.slice(3).trim())}</h2>`)
    } else if (line.startsWith('# ')) {
      closeList()
      body.push(`<h1>${escapeHtml(line.slice(2).trim())}</h1>`)
    } else if (line.startsWith('- ')) {
      if (!inList) {
        body.push('<ul>')
        inList = true
      }
      body.push(`<li>${escapeHtml(line.slice(2).trim())}</li>`)
    } else {
      closeList()
      body.push(`<p>${escapeHtml(trimmed)}</p>`)
    }
  }
  closeList()

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head><meta charset="utf-8" /></head>',
    '<body style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'PingFang SC\', \'Microsoft YaHei\', sans-serif; line-height: 1.6; color: #1f2937; max-width: 680px; margin: 0 auto; padding: 24px;">',
    body.join('\n'),
    '</body>',
    '</html>',
  ].join('\n')
}

async function main() {
  const range = getPreviousWeekRange()
  const { weekStartDate, weekEndDate, weekStartIso, weekEndIso } = range

  let stats
  try {
    stats = await getWeeklyStats(weekStartIso, weekEndIso)
  } catch (err) {
    console.error(`❌ 获取周统计数据失败：${err?.message || err}`)
    process.exit(1)
  }

  const summaryMarkdown = buildSummaryMarkdown(range, stats)

  try {
    await createWeeklyReview({
      weekStart: weekStartDate,
      weekEnd: weekEndDate,
      emailsSentCount: toNumber(stats?.emailsSentCount),
      repliesReceivedCount: toNumber(stats?.repliesReceivedCount),
      avgCorrectness: toNumber(stats?.avgCorrectness),
      avgPoliteness: toNumber(stats?.avgPoliteness),
      avgSuitability: toNumber(stats?.avgSuitability),
      totalScores: toNumber(stats?.totalScores),
      summaryMarkdown,
    })
    console.log(`✅ 每周回顾已保存到 Supabase：${weekStartDate} ~ ${weekEndDate}`)
  } catch (err) {
    console.error(`❌ 保存每周回顾到 Supabase 失败：${err?.message || err}`)
    process.exit(1)
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    try {
      fs.appendFileSync(summaryPath, `## 📊 English Daily 每周回顾\n\n${summaryMarkdown}\n\n`)
      console.log(`✅ 每周回顾已写入 GITHUB_STEP_SUMMARY：${summaryPath}`)
    } catch (err) {
      console.warn(`⚠️ 写入 GITHUB_STEP_SUMMARY 失败：${err?.message || err}`)
    }
  }
  console.log(summaryMarkdown)

  try {
    await sendMail({
      subject: `📊 English Daily 每周回顾 (${weekStartDate} ~ ${weekEndDate})`,
      text: summaryMarkdown,
      html: markdownToHtml(summaryMarkdown),
    })
    console.log('✅ 每周回顾邮件已发送')
  } catch (err) {
    console.warn(`⚠️ 每周回顾邮件发送失败（数据已保存到 Supabase）：${err?.message || err}`)
  }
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
    console.error(`❌ 每周回顾生成失败：${err?.message || err}`)
    process.exit(1)
  })
}