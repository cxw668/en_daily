#!/usr/bin/env node
/**
 * send-email.js
 * -------------
 * 每日定时邮件：通过 QQ 邮箱 SMTP 发送一封职场英语写作练习邮件，
 * 内容包含今日场景与写作任务，等待用户回复后再用 score-reply.js 打分。
 *
 * 运行方式（GitHub Actions / 本地测试）：
 *   QQ_SMTP_USER=你的QQ邮箱@qq.com
 *   QQ_SMTP_PASS=QQ邮箱SMTP授权码（注意：不是QQ登录密码！）
 *   QQ_SMTP_TO=收件人邮箱（可和发件人相同）
 *   QQ_SMTP_NAME=发件人显示姓名（可选）
 *   SUPABASE_URL=Supabase 项目地址
 *   SUPABASE_SERVICE_ROLE_KEY=Supabase service role key
 *   node scripts/send-email.js
 *
 * 所有配置项免费：QQ 邮箱 SMTP + GitHub Actions。
 * 发送成功后会通过 scripts/db.js 将记录写入 Supabase emails_sent 表。
 */

import { sendMail } from './mail.js'
import { logEmailSent } from './db.js'

// 今日写作题目：按北京时间日期轮转，保证每天不重复（循环周期 14 天）
/** @typedef {{ scenario: string, task: string, hint: string }} Prompt */

/** @type {Prompt[]} */
const PROMPTS = [
  {
    scenario: '请假 / 迟到 / 早退',
    task: '你明天早上要去医院，需要请假半天。请写一封邮件给经理，说明原因、请假时间，并提出你的工作如何安排。',
    hint: '可用 I would like to request half a day off..., I will make sure my tasks are covered by...',
  },
  {
    scenario: '回复晚了 / 延期交付',
    task: '同事三天前发邮件要一份报告，你还没回复，报告也还没做完。请写一封道歉邮件，解释原因并给出新的交付日期。',
    hint: '可用 Please accept my apologies for the delayed reply..., I will send the report by [date].',
  },
  {
    scenario: '跟进未回复 / 催进度',
    task: '你上周发给对方一份合同草稿，对方至今没回音。请写一封礼貌的跟进邮件，询问进度并表达愿意修改的意愿。',
    hint: '可用 I’m writing to follow up on the contract draft I sent..., Please let me know if you have any questions.',
  },
  {
    scenario: '请求帮助 / 文件 / 审阅',
    task: '你需要另一个部门的同事审阅一份演示文稿，并请他们在周五前给出反馈。请写请求邮件，说明审阅要点和截止时间。',
    hint: '可用 Could you please review the attached presentation..., Your feedback by Friday would be greatly appreciated.',
  },
  {
    scenario: '任务接收 / 汇报 / 卡住 / 完成',
    task: '经理交给你一个新任务，但你手头工作已满。请写邮件汇报现状，说明哪件事需要推迟，并建议优先顺序。',
    hint: '可用 I want to flag that my current capacity is fully allocated..., Could we prioritize X over Y?',
  },
  {
    scenario: '抄送 / 拉人 / 知会',
    task: '你和供应商沟通确认了交货日期，现在需要把这个结论抄送给你的团队并让供应商知道大家都已知悉。请写一封知会邮件。',
    hint: '可用 I’d like to confirm that delivery is scheduled for..., I’ve cc’d the team so everyone is in the loop.',
  },
  {
    scenario: '会议预约 / 改期',
    task: '你想和客户下周三下午预约一次 30 分钟的会议，但你周三上午有冲突。请写邮件提出两个可选时段并请对方确认。',
    hint: '可用 Are you available for a 30-minute call next Wednesday at 2 PM or 4 PM?, Please let me know which slot works best.',
  },
  {
    scenario: '结束语与祝福',
    task: '项目结束，你要给全程配合的团队写一封总结感谢邮件，肯定大家的贡献并祝大家后续工作顺利。',
    hint: '可用 I’d like to thank everyone for their hard work..., Wishing you all continued success.',
  },
  {
    scenario: '问候与自我介绍',
    task: '你是新加入团队的成员，给所在部门所有人写一封自我介绍邮件，说明你的职责，并表达期待与大家协作。',
    hint: '可用 I’m delighted to join the team as [role], I look forward to working with all of you.',
  },
  {
    scenario: '礼貌表达不同意见',
    task: '同事在群邮件里提出一个你认为不合理的方案。请写回复，表达赞赏的同时委婉提出你的不同意见和理由。',
    hint: '可用 I appreciate the thinking behind this proposal., However, I have some concerns about..., I’d suggest we consider...',
  },
  {
    scenario: '给予 / 接受反馈',
    task: '你的同事完成了一份文档，质量不错但有几处需要改。请写反馈邮件，具体指出问题并给出改进建议。',
    hint: '可用 Overall this is well written., One suggestion would be to..., Could you clarify the part about...?',
  },
  {
    scenario: '跨部门沟通 / 协作邀请',
    task: '你需要市场部配合提供产品素材，以完成本周的客户演示。请写邮件说明需要什么素材、用途和截止时间。',
    hint: '可用 To support the client demo this Friday, could the marketing team share..., We would need the files by Wednesday EOD.',
  },
  {
    scenario: '投诉 / 提出问题',
    task: '你收到的办公设备有故障，已经影响工作。请写邮件给行政/IT部门描述问题，并请求尽快更换或维修。',
    hint: '可用 I’m writing to report an issue with my laptop..., The problem is affecting my productivity., Could you please arrange a replacement?',
  },
  {
    scenario: '辞职 / 离职交接',
    task: '你决定离职，需要写离职邮件给经理和 HR，说明离职日期，并列出你手头未完成的工作和交接计划。',
    hint: '可用 I am writing to formally resign from my position, My last working day will be..., I will prepare a handover document covering...',
  },
]

/**
 * 转义 HTML 特殊字符，避免题目内容破坏邮件 HTML 结构。
 *
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 根据当前时间构造今日邮件内容（按北京时间 UTC+8 轮转题目）。
 *
 * @returns {{ dayIndex: number, dateStr: string, today: Prompt, subject: string, html: string, text: string }}
 */
function buildDailyEmail() {
  // 北京时间（UTC+8）的日期序号，用于题目轮转
  const dayIndex = Math.floor((Date.now() + 8 * 3600 * 1000) / 86400000) % PROMPTS.length
  const dateStr = new Date().toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })
  const today = PROMPTS[dayIndex]
  const subject = `🌅 English Daily - ${dateStr} - ${today.scenario} 写作练习`

  const safeDateStr = escapeHtml(dateStr)
  const safeScenario = escapeHtml(today.scenario)
  const safeTask = escapeHtml(today.task)
  const safeHint = escapeHtml(today.hint)

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeDateStr} - ${safeScenario}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Microsoft YaHei, sans-serif; line-height: 1.6; color: #222; }
  .container { max-width: 640px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; }
  .header { background: #0f62fe; color: #fff; padding: 16px 20px; border-radius: 8px 8px 0 0; font-size: 20px; font-weight: 700; }
  .badge { display: inline-block; background: #e7f3ff; color: #0f62fe; border: 1px solid #0f62fe; padding: 4px 10px; border-radius: 12px; font-size: 12px; margin-right: 8px; }
  .meta { color: #666; font-size: 13px; margin: 12px 0; border-bottom: 1px solid #f3f4f6; padding-bottom: 8px; }
  h2 { color: #0f62fe; margin-top: 0; }
  .scenario { background: #f9fafb; padding: 12px 16px; border-left: 4px solid #0f62fe; margin: 16px 0; }
  .task { background: #f0fdf4; padding: 12px 16px; border-left: 4px solid #10b981; margin: 16px 0; white-space: pre-wrap; }
  .hint { background: #fffbeb; padding: 12px 16px; border-left: 4px solid #f59e0b; margin: 16px 0; font-size: 14px; }
  .instructions { background: #f3f4f6; padding: 16px; border-radius: 8px; margin-top: 20px; font-size: 14px; }
  .instructions ul { margin: 8px 0; padding-left: 20px; }
  .footer { margin-top: 24px; font-size: 12px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 12px; }
  a { color: #0f62fe; }
</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="badge">English Daily</span>🌅 每日职场英语写作练习
    </div>
    <div class="meta">日期：${safeDateStr} &nbsp;•&nbsp; 场景：${safeScenario}</div>

    <div class="scenario">
      📌 今日场景：${safeScenario}
    </div>

    <h2>今日写作任务</h2>
    <div class="task">${safeTask}</div>

    <div class="hint">
      💡 参考句型：${safeHint}
    </div>

    <div class="instructions">
      <strong>📝 怎么做：</strong>
      <ul>
        <li>用英文写出你的回复邮件 / Teams 消息（可直接参考上面的提示句型）。</li>
        <li><strong>直接“回复”这封邮件</strong>，用英文写出你的回复即可。系统会每 15 分钟自动检查回复并打分，然后把打分结果邮件发回给你。</li>
        <li>也可以把回复正文复制下来，在 GitHub 仓库点击 <strong>Actions → “Score My Email Reply” → Run workflow</strong> 手动打分。</li>
      </ul>
    </div>

    <div class="footer">
      English Daily / 英语每日练习 — 职场英语邮件、Teams、会议实用句型<br>
      此邮件由 GitHub Actions 定时自动发送（QQ 邮箱 SMTP，免费）。<br>
      不再需要此服务可在仓库的 <code>.github/workflows/daily-email.yml</code> 中禁用定时任务。
    </div>
  </div>
</body>
</html>`

  const text = `English Daily - 每日职场英语写作练习 (${dateStr})
场景：${today.scenario}

任务：
${today.task}

参考句型：${today.hint}

怎么做：
1. 用英文写出你的回复邮件 / Teams 消息。
2. 直接回复这封邮件，把你的英文写作发回来；系统会每 15 分钟自动检查回复并打分，然后把打分结果邮件发回给你。
3. 也可以把回复正文复制到 GitHub Actions 的 "Score My Email Reply" workflow 中手动打分，获得“正确性 / 礼貌度 / Teams-Outlook 适配度”打分及润色建议。

English Daily / 英语每日练习
`

  return { dayIndex, dateStr, today, subject, html, text }
}

async function main() {
  const { dayIndex, today, subject, html, text } = buildDailyEmail()
  const info = await sendMail({ subject, text, html })

  const recipient = process.env.QQ_SMTP_TO
  console.log('✅ 邮件发送成功：', info.messageId)
  console.log('   收件人:', recipient)

  // 写入 Supabase（失败不影响邮件发送结果）
  try {
    const row = await logEmailSent({
      recipient_email: recipient,
      subject,
      scenario: today.scenario,
      task: today.task,
      message_id: info.messageId,
      day_index: dayIndex,
    })
    console.log('   Supabase 记录 ID:', row?.id ?? '(未知)')
  } catch (err) {
    console.warn('⚠️ 邮件发送成功，但写入 Supabase 失败：', err.message)
  }
}

main().catch((err) => {
  console.error('❌ 发送失败：', err.message)
  process.exit(1)
})
