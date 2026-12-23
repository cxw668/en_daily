# 自动化服务设置指南（邮件推送 / 打分 / Supabase 存储 / 每周回顾）

English Daily 通过 GitHub Actions 实现全自动闭环：

```
每天 08:07（北京时间） daily-email.yml
        ↓
QQ 邮箱 SMTP 发送今日写作练习邮件 → 记录写入 Supabase emails_sent
        ↓
你直接回复这封邮件（写出英文答案）
        ↓
check-replies.yml 每天 12:30 / 21:30（北京时间）通过 IMAP 回溯最近 7 天邮件
        ↓
对比 Supabase emails_sent / user_replies / scores：新回复写入 user_replies（没有 scores 行 = 待打分标记）
        ↓
仅当数据库存在待打分回复时触发 score 任务
        ↓
读取 user_replies 中未打分的行 → OpenRouter 免费模型回退链打分 → 写入 scores 并回邮打分结果
        ↓
每周一 08:15（北京时间） weekly-review.yml
        ↓
统计上周一至周日数据 → 写入 weekly_reviews（按 week_start 幂等更新）
        ↓
生成中文回顾并发送邮件
```

也可以继续用 Actions → **Score My Email Reply** 手动粘贴正文打分。

## 一、一次性准备

### 1. 创建 Supabase 表与索引

打开 Supabase Dashboard → **SQL Editor**，把仓库中 `supabase/schema.sql` 的全部内容粘贴进去执行一次。脚本是幂等的，可重复执行。

会创建 4 张表与对应索引：

| 表 | 用途 | 主要索引 |
|----|------|----------|
| `emails_sent` | 每日发出的练习邮件 | `sent_at desc`、`(recipient_email, sent_at desc)`、`message_id` 部分索引 |
| `user_replies` | 用户提交的英文回复 | `received_at desc`、`email_id` |
| `scores` | 每次打分的三项分数、总分、反馈与模型名 | `reply_id`、`scored_at desc` |
| `weekly_reviews` | 每周回顾汇总（`week_start` 唯一） | `week_start desc` |

四张表均已启用 RLS 且不开放 anon 策略，只有持有 `SUPABASE_SERVICE_ROLE_KEY` 的服务端脚本可以读写。

### 2. 获取 OpenRouter API Key

在 <https://openrouter.ai/keys> 创建 API Key。未配置模型变量时会按内置的免费模型回退链依次尝试（当前为 `nvidia/nemotron-3-ultra-550b-a55b:free`、`openrouter/free`、`nvidia/nemotron-3.5-super-vl:free`、`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`）；当所有模型都限流、超时或返回无法解析时，脚本会自动降级为本地规则打分并在结果中注明，不会中断流程。

### 3. 获取 QQ 邮箱 SMTP 授权码

1. 登录 [QQ 邮箱](https://mail.qq.com) 网页版。
2. **设置 → 账户 → SMTP/IMAP/POP3 服务 → 开启 SMTP 服务**。
3. 按提示完成短信验证，得到 **16 位授权码**（不是 QQ 登录密码）。
4. 同一页面同时开启 **IMAP/SMTP 服务**（自动收信打分需要 IMAP，授权码与 SMTP 共用）。
5. 如果之前已经执行过旧版 schema，请重新在 Supabase SQL Editor 执行最新版 `supabase/schema.sql`，它会为 `user_replies` 增加 `source_message_id` 列和唯一索引（用于回复去重）。

本地可用 `npm run email:setup` 交互式写入 `.env`（已被 `.gitignore` 忽略）。

### 4. 配置 GitHub 仓库环境变量

进入仓库 **Settings → Secrets and variables → Actions**，把下面变量配置到 **Repository secrets**（或非敏感的放到 **Variables**，工作流对两者都兼容）：

| 变量名 | 必填 | 说明 |
|--------|------|------|
| `SUPABASE_URL` | 是 | Supabase 项目 URL，如 `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | 是 | Supabase service_role 密钥，务必放在 Secrets |
| `OPENROUTER_API_KEY` | 是 | OpenRouter API Key，务必放在 Secrets |
| `OPENROUTER_MODEL` | 否 | 不填则使用脚本内置的免费模型回退链 |
| `OPENROUTER_SITE_URL` | 否 | OpenRouter 请求头 `HTTP-Referer` |
| `OPENROUTER_APP_NAME` | 否 | OpenRouter 请求头 `X-Title`，默认 `English Daily` |
| `QQ_SMTP_USER` | 是 | 发件 QQ 邮箱地址 |
| `QQ_SMTP_PASS` | 是 | QQ 邮箱 SMTP 授权码，务必放在 Secrets |
| `QQ_SMTP_TO` | 是 | 收件人邮箱（可与发件人相同） |
| `QQ_SMTP_NAME` | 否 | 发件人显示名称，默认 `English Daily` |
| `QQ_IMAP_HOST` | 否 | IMAP 主机，默认 `imap.qq.com` |
| `QQ_IMAP_PORT` | 否 | IMAP 端口，默认 `993`（SSL） |
| `QQ_IMAP_USER` | 否 | 收信邮箱账号，默认复用 `QQ_SMTP_USER` |
| `QQ_IMAP_PASS` | 否 | 收信邮箱授权码，默认复用 `QQ_SMTP_PASS` |
| `VITE_SUPABASE_URL` | 否 | 仅 docs 站点的前端 SupabaseData 组件使用 |
| `VITE_SUPABASE_ANON_KEY` | 否 | 同上，仅前端使用 anon key |

> 不要混淆：服务端脚本只使用 `SUPABASE_SERVICE_ROLE_KEY`，前端组件只使用 `VITE_SUPABASE_ANON_KEY`。

## 二、工作流说明

| 工作流 | 触发 | 执行脚本 |
|--------|------|----------|
| `.github/workflows/daily-email.yml` | 每天 UTC 00:07（北京时间 08:07）自动触发，也可手动运行 | `scripts/send-email.js` |
| `.github/workflows/check-replies.yml` | 每天北京时间 12:30 / 21:30 自动触发，也支持手动运行与 `repository_dispatch`（`check-replies`） | `scripts/check-replies.js` + `scripts/score-reply.js --pending` |
| `.github/workflows/score-reply.yml` | 手动触发，输入 `reply`（你的英文回复正文） | `scripts/score-reply.js` |
| `.github/workflows/weekly-review.yml` | 每周一 UTC 00:15（北京时间周一 08:15）自动触发，也可手动运行 | `scripts/weekly-review.js` |

> GitHub Actions 的 `schedule` 定时触发经常延迟几分钟到几十分钟（尤其整点），这是 GitHub 平台的正常行为；已把每日发信放到 00:07 UTC 降低延迟。需要立刻执行时可在 Actions 页面手动运行。

GitHub Actions 的 cron 使用 **UTC**，北京时间 = UTC+8。修改发信或周报时间只需调整对应工作流中的 `cron` 字段。

## 三、本地试跑

```bash
npm install

# 发送每日练习邮件（会真实发信并写入 Supabase）
npm run email:send

# 对一段英文回复打分（需配置 OPENROUTER_API_KEY / SUPABASE_*）
npm run email:score -- "Dear Manager, ..."

# 通过 IMAP 检查回复并在 user_replies 中标记待打分（需开启 QQ 邮箱 IMAP 服务）
npm run email:check

# 对 user_replies 中尚未打分的回复补打分并回邮结果
npm run email:score-pending

# 生成上一周的回顾并发送回顾邮件
npm run weekly:review
```

本地脚本会通过 `node --env-file-if-exists=.env` 自动读取仓库根目录的 `.env`（Node ≥ 22），无需手动 export；GitHub Actions 中则由工作流注入 Secrets/Variables。

## 四、文件结构

```
scripts/
  mail.js              # QQ SMTP 发信封装
  send-email.js        # 每日练习邮件 + 写入 emails_sent
  check-replies.js     # IMAP 检查回复、对比数据库、标记待打分
  score-reply.js       # OpenRouter 模型回退链打分（支持 --pending 处理数据库待打分回复）
  weekly-review.js     # 上一周（北京时间周一至周日）统计、周报入库与邮件发送
  db.js                # Supabase 数据访问函数
  supabase.js          # 懒加载 Supabase 客户端
  setup-email.js       # 本地 .env 交互式配置
supabase/
  schema.sql           # 表、约束、索引、RLS（在 SQL Editor 执行）
.github/workflows/
  daily-email.yml
  check-replies.yml
  score-reply.yml
  weekly-review.yml
.env.example           # 环境变量模板
```

## 五、注意事项

1. `QQ_SMTP_PASS`、`OPENROUTER_API_KEY`、`SUPABASE_SERVICE_ROLE_KEY` 属于高敏感凭证，只放在 GitHub Secrets 或本地 `.env`，不要提交到 git。
2. 邮件发送成功但 Supabase 写入失败时，`send-email.js` 只打印警告，不会让工作流失败；打分脚本同理，结果仍会输出到 Actions Summary。
3. 周报任务读取的是**上一周**（周一 00:00 至周日 23:59:59，北京时间）的数据；同一周重复运行会按 `week_start` 更新已有记录。
4. 如果想停用定时服务，在 Actions 页面禁用对应工作流，或删除其 `schedule` 触发器即可。