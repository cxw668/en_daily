/**
 * Supabase data storage layer re-exports.
 * Easy import from any page or component:
 *   import { supabase, saveRecord, getRecord, listRecords, updateRecord, deleteRecord } from "@/supabase"
 */

// Client
export { supabase, getSupabaseClient } from "./client"

// Types
export type {
  BaseModel,
  LearningProgress,
  PracticeRecord,
  UserPreferences,
  LoginSession,
  UserProfile,
} from "./types"

// Storage functions
export {
  saveRecord,
  getRecord,
  listRecords,
  updateRecord,
  deleteRecord,
  saveLearningProgress,
  getLearningProgress,
  listPracticeRecords,
  savePracticeRecord,
} from "./storage"