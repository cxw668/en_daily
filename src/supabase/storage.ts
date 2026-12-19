import { supabase } from "./client"
import type {
  LearningProgress,
  PracticeRecord,
  UserPreferences,
  LoginSession,
  UserProfile,
  BaseModel,
} from "./types"

/** Generic storage result type */
export type StorageResult<T> = {
  data: T | null
  error: Error | null
}

/** Generic insert return type */
export type InsertReturn<T> = {
  data: T | null
  error: Error | null
}

/** Generic update return type */
export type UpdateReturn<T> = {
  data: T | null
  error: Error | null
}

/** Generic delete return type */
export type DeleteReturn = {
  data: { id: string } | null
  error: Error | null
}

/**
 * saveRecord - Insert a row into any Supabase table
 * @param table - The table name
 * @param data - The data to insert (must match table schema)
 * @returns InsertReturn with the inserted data or error
 */
export async function saveRecord<T>(table: string, data: T): Promise<InsertReturn<T>> {
  const { data: result, error } = await supabase.from(table).insert(data).select()

  if (error) {
    return { data: null, error }
  }

  return { data: result as T, error: null }
}

/**
 * getRecord - Fetch a row by id from any Supabase table
 * @param table - The table name
 * @param id - The row id
 * @returns StorageResult with the fetched data or error
 */
export async function getRecord<T>(table: string, id: string): Promise<StorageResult<T>> {
  const { data, error } = await supabase.from(table).select().eq("id", id).single()

  if (error) {
    return { data: null, error }
  }

  return { data: data as T, error: null }
}

/**
 * listRecords - List rows with optional filter from any Supabase table
 * @param table - The table name
 * @param filter - Optional filter object { key: operator, value } or null for no filter
 * @returns StorageResult with the list of data or error
 */
export async function listRecords<T>(
  table: string,
  filter?: { key: string; operator: "eq" | "neq" | "gt" | "lt" | "gte" | "lte"; value: unknown }
): Promise<StorageResult<T[]>> {
  let query = supabase.from(table).select()

  if (filter) {
    query = query[filter.operator](filter.key, filter.value)
  }

  const { data, error } = await query

  if (error) {
    return { data: null, error }
  }

  return { data: data as T[], error: null }
}

/**
 * updateRecord - Update a row by id in any Supabase table
 * @param table - The table name
 * @param id - The row id
 * @param data - The data to update
 * @returns UpdateReturn with the updated data or error
 */
export async function updateRecord<T>(
  table: string,
  id: string,
  data: Partial<T>
): Promise<UpdateReturn<T>> {
  const { data: result, error } = await supabase.from(table).update(data).eq("id", id).select()

  if (error) {
    return { data: null, error }
  }

  return { data: result as T, error: null }
}

/**
 * deleteRecord - Delete a row by id from any Supabase table
 * @param table - The table name
 * @param id - The row id
 * @returns DeleteReturn with the deleted id or error
 */
export async function deleteRecord(table: string, id: string): Promise<DeleteReturn> {
  const { data, error } = await supabase.from(table).delete().eq("id", id).select()

  if (error) {
    return { data: null, error }
  }

  return { data: { id }, error: null }
}

/**
 * Save learning progress record
 * @param progress - The learning progress data
 * @returns InsertReturn with the result
 */
export async function saveLearningProgress(
  progress: Omit<LearningProgress, "id" | "created_at" | "updated_at">
): Promise<InsertReturn<LearningProgress>> {
  return saveRecord<LearningProgress>("learning_progress", {
    ...progress,
    id: progress.user_id + "_" + progress.lesson_id,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })
}

/**
 * Get learning progress record by composite key
 * @param userId - The user id
 * @param lessonId - The lesson id
 * @returns StorageResult with the learning progress or error
 */
export async function getLearningProgress(
  userId: string,
  lessonId: string
): Promise<StorageResult<LearningProgress>> {
  return getRecord<LearningProgress>("learning_progress", userId + "_" + lessonId)
}

/**
 * List practice records with optional filter
 * @param userId - Optional user id filter
 * @returns StorageResult with the list of practice records or error
 */
export async function listPracticeRecords(
  userId?: string
): Promise<StorageResult<PracticeRecord[]>> {
  const filter = userId ? { key: "user_id", operator: "eq", value: userId } : undefined
  return listRecords<PracticeRecord>("practice_records", filter)
}

/**
 * Save a practice record
 * @param record - The practice record data
 * @returns InsertReturn with the result
 */
export async function savePracticeRecord(
  record: Omit<PracticeRecord, "id" | "created_at" | "updated_at">
): Promise<InsertReturn<PracticeRecord>> {
  return saveRecord<PracticeRecord>("practice_records", {
    ...record,
    id: record.user_id + "_" + record.phrase_id,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })
}