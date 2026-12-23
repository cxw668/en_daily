/**
 * mail.js
 * -------
 * QQ 邮箱 SMTP 发信封装（nodemailer）。
 *
 * 需要环境变量：
 *   QQ_SMTP_USER  - 发件 QQ 邮箱地址（必填）
 *   QQ_SMTP_PASS  - QQ 邮箱 SMTP 授权码，不是 QQ 登录密码（必填，也可用 QQ_SMTP）
 *   QQ_SMTP_TO    - 默认收件人邮箱（必填）
 *   QQ_SMTP_NAME  - 发件人显示名称（可选，默认 "English Daily"）
 */

import nodemailer from 'nodemailer'

/**
 * @typedef {Object} MailConfig
 * @property {string} user - QQ 邮箱地址（SMTP 用户名）
 * @property {string} pass - QQ 邮箱 SMTP 授权码
 * @property {string} to - 默认收件人邮箱
 * @property {string} name - 发件人显示名称
 */

/**
 * 读取并校验邮件相关环境变量。
 *
 * @returns {MailConfig}
 * @throws {Error} 当必填环境变量缺失时抛出，错误信息列出所有缺失的变量名
 */
export function getMailConfig() {
  const user = process.env.QQ_SMTP_USER
  const pass = process.env.QQ_SMTP_PASS || process.env.QQ_SMTP
  const to = process.env.QQ_SMTP_TO
  const missing = []
  if (!user) missing.push('QQ_SMTP_USER')
  if (!pass) missing.push('QQ_SMTP_PASS（或 QQ_SMTP）')
  if (!to) missing.push('QQ_SMTP_TO')
  if (missing.length > 0) {
    throw new Error(
      `缺少邮件相关环境变量：${missing.join(', ')}（请检查 GitHub Secrets/Variables 或本地 .env 配置）`,
    )
  }

  return {
    user,
    pass,
    to,
    name: process.env.QQ_SMTP_NAME || 'English Daily',
  }
}

/**
 * 创建 QQ 邮箱 SMTP 传输器。
 *
 * @param {MailConfig} config
 * @returns {import('nodemailer').Transporter}
 */
function createTransporter(config) {
  return nodemailer.createTransport({
    host: 'smtp.qq.com',
    port: 465,
    secure: true, // QQ 邮箱 SMTP SSL
    auth: {
      user: config.user,
      pass: config.pass,
    },
  })
}

/**
 * 发送一封邮件。
 *
 * @param {Object} params
 * @param {string} params.subject - 邮件主题
 * @param {string} [params.text] - 纯文本正文
 * @param {string} [params.html] - HTML 正文
 * @param {string} [params.to] - 收件人，默认使用 QQ_SMTP_TO
 * @returns {Promise<import('nodemailer').SentMessageInfo>} nodemailer 的发送结果（含 messageId）
 */
export async function sendMail({ subject, text, html, to }) {
  const config = getMailConfig()
  const transporter = createTransporter(config)
  const from = `"${config.name}" <${config.user}>`

  const info = await transporter.sendMail({
    from,
    to: to || config.to,
    subject,
    text,
    html,
  })

  return info
}
