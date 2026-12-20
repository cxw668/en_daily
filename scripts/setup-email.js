#!/usr/bin/env node
/**
 * setup-email.js
 * --------------
 * QQ 邮箱 SMTP 一次性配置向导。
 * 运行一次：node scripts/setup-email.js
 * 它会把 QQ 邮箱地址、SMTP 授权码、收件人、发件人姓名写入本地 .env，
 * 并打印需要在 GitHub 仓库 Secrets 中填写的信息。
 *
 * 配置步骤（全部免费）：
 * 1. 用浏览器打开 QQ 邮箱（mail.qq.com），登录。
 * 2. 点击“设置” → “账户” → 找到“SMTP/IMAP/POP3 服务” → 开启 SMTP 服务。
 * 3. 按提示通过短信验证，获取 16 位【授权码】（不是 QQ 登录密码，也不是邮箱密码）。
 * 4. 运行本脚本，按提示把 QQ 邮箱地址和授权码输入一次即可。
 */

import fs from 'fs'
import path from 'path'
import readline from 'readline'

const ENV_PATH = path.resolve('.env')

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
})

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve))
}

async function main() {
  console.log('==================================================')
  console.log('  QQ 邮箱 SMTP 一次性配置（English Daily 定时邮件）')
  console.log('==================================================\n')
  console.log('前置步骤（请先完成）：')
  console.log('  1. 登录 QQ 邮箱网页版 mail.qq.com')
  console.log('  2. 设置 → 账户 → 开启 SMTP/IMAP/POP3 服务')
  console.log('  3. 获取 16 位【授权码】（注意：是授权码，不是 QQ 登录密码！）')
  console.log('  4. 同时开启 IMAP 服务（自动检查回复邮件并打分需要，授权码与 SMTP 共用）\n')

  const user = await ask('📧 你的 QQ 邮箱地址（例如 123456@qq.com）：').then((s) => s.trim())
  const pass = await ask('🔐 QQ 邮箱 SMTP 授权码（16 位，输入时不显示）：').then((s) => s.trim())
  const to = await ask(`📥 收件人邮箱（回收每日邮件，直接回车则与发件人相同 ${user}）：`).then((s) => s.trim()) || user
  const name = await ask('👤 发件人显示姓名（直接回车使用 English Daily）：').then((s) => s.trim()) || 'English Daily'

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)) {
    console.error('❌ 邮箱地址格式不正确')
    process.exit(1)
  }
  if (!pass) {
    console.error('❌ 授权码不能为空')
    process.exit(1)
  }

  const envContent = `# QQ 邮箱 SMTP 配置（English Daily 定时邮件，免费）
# 通过 scripts/setup-email.js 一次性生成，本文件已加入 .gitignore，请勿提交到 git
QQ_SMTP_USER=${user}
QQ_SMTP_PASS=${pass}
QQ_SMTP_TO=${to}
QQ_SMTP_NAME=${name}
`

  fs.writeFileSync(ENV_PATH, envContent, { encoding: 'utf-8' })
  rl.close()

  console.log(`\n✅ 本地配置已写入：${ENV_PATH}`)
  console.log('\n==================================================')
  console.log('  接下来：在 GitHub 仓库添加以下 Secrets')
  console.log('  仓库页面 → Settings → Secrets and variables → Actions')
  console.log('==================================================\n')
  console.log(`  QQ_SMTP_USER = ${user}`)
  console.log(`  QQ_SMTP_PASS = ${pass}`)
  console.log(`  QQ_SMTP_TO   = ${to}`)
  console.log(`  QQ_SMTP_NAME = ${name}\n`)
  console.log('  此外还需在 GitHub Secrets 配置：')
  console.log('    SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY（邮件与打分存储）')
  console.log('    OPENROUTER_API_KEY（回复打分，模型默认 nvidia/nemotron-3.5-super-vl:free）')
  console.log('    OPENROUTER_MODEL（可选）\n')
  console.log('  数据库表与索引请先在 Supabase SQL Editor 执行 supabase/schema.sql。')
  console.log('添加完成后，每天 08:00（北京时间）将自动收到一封写作练习邮件；每周一 08:15 自动发送周报。')
  console.log('也可在 Actions 页面手动点击 "Daily English Email → Run workflow" 立即测试。')
}

main().catch((err) => {
  console.error('❌ 配置失败：', err.message)
  rl.close()
  process.exit(1)
})
