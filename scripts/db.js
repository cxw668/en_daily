/**
 * Database storage functions for the English Daily application.
 * Uses the lazily-created Supabase client from scripts/supabase.js.
 *
 * Exported functions:
 *   logEmailSent        - Log an email send event
 *   findLatestEmailId          - Find the latest emails_sent.id for a recipient
 *   findEmailIdByMessageId     - Find emails_sent.id by SMTP Message-ID
 *   findReplyBySourceMessageId - Check whether an inbound email was already processed
 *   storeReply                 - Store a user reply email
 *   storeScore          - Store a scoring result
 *   getWeeklyStats      - Get stats for a given week range
 *   createWeeklyReview  - Upsert a weekly review record
 *
 * @typedef {Object} EmailSentRecord
 * @property {string} id
 * @property {string} recipient_email
 * @property {string} subject
 * @property {string} scenario
 * @property {string | null} task
 * @property {string | null} message_id
 * @property {number} day_index
 * @property {string} sent_at
 *
 * @typedef {Object} UserReplyRecord
 * @property {string} id
 * @property {string | null} email_id
 * @property {string} reply_text
 * @property {string} source
 * @property {string | null} source_message_id
 * @property {string} received_at
 *
 * @typedef {Object} ScoreRecord
 * @property {string} id
 * @property {string} reply_id
 * @property {number} correctness
 * @property {number} politeness
 * @property {number} suitability
 * @property {number} total
 * @property {string} feedback_markdown
 * @property {string} model_used
 * @property {string} scored_at
 *
 * @typedef {Object} WeeklyReviewRecord
 * @property {string} id
 * @property {string} week_start
 * @property {string} week_end
 * @property {number} emails_sent_count
 * @property {number} replies_received_count
 * @property {number} avg_correctness
 * @property {number} avg_politeness
 * @property {number} avg_suitability
 * @property {number} total_scores
 * @property {string} summary_markdown
 * @property {string} generated_at
 */

import { getSupabase } from './supabase.js'

/**
 * Build a descriptive Error from a Supabase error response.
 *
 * @param {string} action - Human-readable description of the failed operation
 * @param {{ message?: string, code?: string, details?: string, hint?: string }} error
 * @returns {Error}
 */
function dbError(action, error) {
  const parts = [error?.message || 'Unknown Supabase error']
  if (error?.code) parts.push(`code=${error.code}`)
  if (error?.details) parts.push(`details=${error.details}`)
  if (error?.hint) parts.push(`hint=${error.hint}`)
  return new Error(`${action}: ${parts.join(' | ')}`)
}

/**
 * Round a number to 2 decimal places.
 *
 * @param {number} value
 * @returns {number}
 */
function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Log an email send event to the emails_sent table.
 * Should be called after a successful email send in send-email.js.
 *
 * @param {Object} params
 * @param {string} params.recipient_email - Recipient email address
 * @param {string} params.subject - Email subject
 * @param {string} params.scenario - Writing scenario
 * @param {string} [params.task] - Writing task description
 * @param {string} [params.message_id] - SMTP Message-ID
 * @param {number} params.day_index - 14-day cycle index
 * @returns {Promise<EmailSentRecord>} The inserted row
 */
export async function logEmailSent({
  recipient_email,
  subject,
  scenario,
  task,
  message_id,
  day_index,
}) {
  const { data, error } = await getSupabase()
    .from('emails_sent')
    .insert({
      recipient_email,
      subject,
      scenario,
      task: task ?? null,
      message_id: message_id ?? null,
      day_index,
    })
    .select()
    .single()

  if (error) {
    throw dbError('Failed to log email sent to emails_sent', error)
  }

  return data
}

/**
 * Find the UUID of the most recent emails_sent row, optionally filtered by
 * recipient email. Returns null when no matching row exists.
 *
 * @param {string} [recipientEmail] - Recipient email to filter by (optional)
 * @returns {Promise<string | null>} The latest row id, or null
 */
export async function findLatestEmailId(recipientEmail) {
  let query = getSupabase()
    .from('emails_sent')
    .select('id')
    .order('sent_at', { ascending: false })
    .limit(1)

  if (recipientEmail) {
    query = query.eq('recipient_email', recipientEmail)
  }

  const { data, error } = await query.maybeSingle()

  if (error) {
    throw dbError('Failed to find latest email id in emails_sent', error)
  }

  return data ? data.id : null
}

/**
 * Find the emails_sent.id whose SMTP Message-ID matches the given header value.
 * Tries both the bracketed and bare forms because mail clients differ.
 *
 * @param {string} messageId - Message-ID header value, e.g. "<abc@qq.com>"
 * @returns {Promise<string | null>}
 */
export async function findEmailIdByMessageId(messageId) {
  if (!messageId) return null
  const bare = messageId.replace(/^<|>$/g, '').trim()
  const candidates = [...new Set([messageId.trim(), bare, `<${bare}>`])]

  const { data, error } = await getSupabase()
    .from('emails_sent')
    .select('id')
    .in('message_id', candidates)
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    throw dbError('Failed to find email id by message_id in emails_sent', error)
  }

  return data ? data.id : null
}

/**
 * Check whether an inbound email (by Message-ID) has already been stored.
 *
 * @param {string} sourceMessageId - Inbound email Message-ID
 * @returns {Promise<string | null>} Existing user_replies.id or null
 */
export async function findReplyBySourceMessageId(sourceMessageId) {
  if (!sourceMessageId) return null

  const { data, error } = await getSupabase()
    .from('user_replies')
    .select('id')
    .eq('source_message_id', sourceMessageId)
    .maybeSingle()

  if (error) {
    throw dbError('Failed to find reply by source_message_id in user_replies', error)
  }

  return data ? data.id : null
}

/**
 * Store a user reply to the user_replies table.
 *
 * @param {Object} params
 * @param {string | null} [params.email_id] - Associated emails_sent.id (nullable)
 * @param {string} params.reply_text - User's reply text
 * @param {string} [params.source] - Reply source; defaults to 'workflow_dispatch'
 * @param {string | null} [params.source_message_id] - Inbound email Message-ID (for IMAP dedupe)
 * @returns {Promise<UserReplyRecord>} The inserted row
 */
export async function storeReply({ email_id, reply_text, source, source_message_id }) {
  const { data, error } = await getSupabase()
    .from('user_replies')
    .insert({
      email_id: email_id ?? null,
      reply_text,
      source: source || 'workflow_dispatch',
      source_message_id: source_message_id ?? null,
    })
    .select()
    .single()

  if (error) {
    throw dbError('Failed to store reply in user_replies', error)
  }

  return data
}

/**
 * Store a scoring result to the scores table.
 *
 * @param {Object} params
 * @param {string} params.reply_id - Associated user_replies.id
 * @param {number} params.correctness - Correctness score 1-10
 * @param {number} params.politeness - Politeness score 1-10
 * @param {number} params.suitability - Suitability score 1-10
 * @param {number} params.total - Total score (3-30)
 * @param {string} params.feedback_markdown - Feedback markdown text
 * @param {string} params.model_used - Model used for scoring
 * @returns {Promise<ScoreRecord>} The inserted row
 */
export async function storeScore({
  reply_id,
  correctness,
  politeness,
  suitability,
  total,
  feedback_markdown,
  model_used,
}) {
  const { data, error } = await getSupabase()
    .from('scores')
    .insert({
      reply_id,
      correctness,
      politeness,
      suitability,
      total,
      feedback_markdown,
      model_used,
    })
    .select()
    .single()

  if (error) {
    throw dbError('Failed to store score in scores', error)
  }

  return data
}

/**
 * List replies that have not been scored yet.
 *
 * A reply is considered pending when no matching row exists in the scores
 * table; this compares user_replies against scores directly without needing
 * an extra status column.
 *
 * @param {Object} [params]
 * @param {number} [params.limit] - Max pending replies to return (oldest first)
 * @returns {Promise<Array<{id: string, email_id: string | null, reply_text: string, source: string, source_message_id: string | null, received_at: string}>>}
 */
export async function listUnscoredReplies({ limit = 100 } = {}) {
  const pageSize = 500
  const pending = []
  let from = 0

  while (pending.length < limit) {
    const { data, error } = await getSupabase()
      .from('user_replies')
      .select('id, email_id, reply_text, source, source_message_id, received_at, scores(id)')
      .order('received_at', { ascending: true })
      .range(from, from + pageSize - 1)

    if (error) {
      throw dbError('Failed to list unscored replies from user_replies', error)
    }

    const rows = data || []
    for (const row of rows) {
      if (!Array.isArray(row.scores) || row.scores.length === 0) {
        const { scores: _scores, ...reply } = row
        pending.push(reply)
        if (pending.length >= limit) break
      }
    }

    if (rows.length < pageSize) break
    from += pageSize
  }

  return pending
}

/**
 * List sent practice emails since a timestamp together with their replies and
 * scores. Used to compare emails_sent / user_replies / scores before checking
 * IMAP for new replies.
 *
 * @param {string} sinceIso - Lower bound for emails_sent.sent_at (inclusive)
 * @returns {Promise<Array<{id: string, subject: string, sent_at: string, user_replies: Array<{id: string, scores: Array<{id: string}>}>}>>}
 */
export async function listSentEmailsWithRepliesSince(sinceIso) {
  const { data, error } = await getSupabase()
    .from('emails_sent')
    .select('id, subject, sent_at, user_replies(id, scores(id))')
    .gte('sent_at', sinceIso)
    .order('sent_at', { ascending: false })

  if (error) {
    throw dbError('Failed to list sent emails with replies from emails_sent', error)
  }

  return data || []
}

/**
 * Get weekly stats for a given week range (Monday-Sunday).
 *
 * @param {string} weekStartIso - Week start ISO timestamp (inclusive)
 * @param {string} weekEndIso - Week end ISO timestamp (inclusive)
 * @returns {Promise<{
 *   emailsSentCount: number,
 *   repliesReceivedCount: number,
 *   avgCorrectness: number,
 *   avgPoliteness: number,
 *   avgSuitability: number,
 *   totalScores: number
 * }>}
 */
export async function getWeeklyStats(weekStartIso, weekEndIso) {
  const client = getSupabase()

  const { count: emailsCount, error: emailsError } = await client
    .from('emails_sent')
    .select('*', { count: 'exact', head: true })
    .gte('sent_at', weekStartIso)
    .lte('sent_at', weekEndIso)

  if (emailsError) {
    throw dbError('Failed to query emails_sent for weekly stats', emailsError)
  }

  const { count: repliesCount, error: repliesError } = await client
    .from('user_replies')
    .select('*', { count: 'exact', head: true })
    .gte('received_at', weekStartIso)
    .lte('received_at', weekEndIso)

  if (repliesError) {
    throw dbError('Failed to query user_replies for weekly stats', repliesError)
  }

  const { data: scoresData, error: scoresError } = await client
    .from('scores')
    .select('correctness, politeness, suitability')
    .gte('scored_at', weekStartIso)
    .lte('scored_at', weekEndIso)

  if (scoresError) {
    throw dbError('Failed to query scores for weekly stats', scoresError)
  }

  const scores = scoresData || []
  const totalScores = scores.length

  const sumOf = (key) => scores.reduce((sum, row) => sum + Number(row[key] || 0), 0)

  const avgCorrectness = totalScores > 0 ? sumOf('correctness') / totalScores : 0
  const avgPoliteness = totalScores > 0 ? sumOf('politeness') / totalScores : 0
  const avgSuitability = totalScores > 0 ? sumOf('suitability') / totalScores : 0

  return {
    emailsSentCount: emailsCount || 0,
    repliesReceivedCount: repliesCount || 0,
    avgCorrectness: round2(avgCorrectness),
    avgPoliteness: round2(avgPoliteness),
    avgSuitability: round2(avgSuitability),
    totalScores,
  }
}

/**
 * Create or update a weekly review record in the weekly_reviews table.
 * Upserts on week_start so re-running the weekly job is idempotent.
 *
 * @param {Object} params
 * @param {string} params.weekStart - Week start date (YYYY-MM-DD)
 * @param {string} params.weekEnd - Week end date (YYYY-MM-DD)
 * @param {number} params.emailsSentCount - Emails sent that week
 * @param {number} params.repliesReceivedCount - Replies received that week
 * @param {number} params.avgCorrectness - Average correctness score
 * @param {number} params.avgPoliteness - Average politeness score
 * @param {number} params.avgSuitability - Average suitability score
 * @param {number} params.totalScores - Total number of scores that week
 * @param {string} params.summaryMarkdown - Generated summary markdown
 * @returns {Promise<WeeklyReviewRecord>} The upserted row
 */
export async function createWeeklyReview({
  weekStart,
  weekEnd,
  emailsSentCount,
  repliesReceivedCount,
  avgCorrectness,
  avgPoliteness,
  avgSuitability,
  totalScores,
  summaryMarkdown,
}) {
  const { data, error } = await getSupabase()
    .from('weekly_reviews')
    .upsert(
      {
        week_start: weekStart,
        week_end: weekEnd,
        emails_sent_count: emailsSentCount,
        replies_received_count: repliesReceivedCount,
        avg_correctness: avgCorrectness,
        avg_politeness: avgPoliteness,
        avg_suitability: avgSuitability,
        total_scores: totalScores,
        summary_markdown: summaryMarkdown,
        generated_at: new Date().toISOString(),
      },
      { onConflict: 'week_start' }
    )
    .select()
    .single()

  if (error) {
    throw dbError('Failed to create weekly review in weekly_reviews', error)
  }

  return data
}