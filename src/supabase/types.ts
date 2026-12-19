/**
 * Generic TypeScript types for data stored in Supabase.
 * Schema is not defined yet, so types are kept generic and extensible.
 */

/** Base model with common fields */
export interface BaseModel {
  id: string
  created_at: string
  updated_at: string
}

/** Learning progress record */
export interface LearningProgress extends BaseModel {
  user_id: string
  lesson_id: string
  completed: boolean
  score?: number
  time_spent_seconds?: number
  last_accessed: string
}

/** Practice record */
export interface PracticeRecord extends BaseModel {
  user_id: string
  phrase_id: string
  attempted: boolean
  correct: boolean
  response_time_seconds?: number
  session_id?: string
}

/** User preferences */
export interface UserPreferences extends BaseModel {
  user_id: string
  theme: "light" | "dark" | "system"
  notification_enabled: boolean
  email_language: "en" | "zh"
  last_selected_phrase_id?: string
}

/** Login session metadata */
export interface LoginSession extends BaseModel {
  user_id: string
  supabase_session_id: string
  ip_address?: string
  user_agent?: string
}

/** Extended user profile */
export interface UserProfile extends BaseModel {
  user_id: string
  display_name: string
  preferred_learning_time?: string
  experience_level: "beginner" | "intermediate" | "advanced"
  total_phrases_practiced?: number
  total_sessions_completed?: number
}