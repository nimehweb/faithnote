import type { SupabaseClient } from '@supabase/supabase-js'
import type { SyncedTableName } from '../db/types'
import type { SyncBackend, SyncCursor } from './backend'

/**
 * Explicit column lists. We never call `select('*')`: every pull names its columns
 * and always filters by `user_id`.
 */
export const REMOTE_COLUMNS: Record<SyncedTableName, string> = {
  notes:
    'id,user_id,title,church,preacher,note_date,type,category,scriptures,mode,body,plain_text,pinned,meta,trashed_at,deleted,deleted_at,created_at,updated_at',
  verses:
    'id,user_id,ref,text,translation,book,chapter,verse_start,verse_end,deleted,deleted_at,created_at,updated_at',
  prayers:
    'id,user_id,topic,category,status,answered_at,scripture_refs,reflections,trashed_at,deleted,deleted_at,created_at,updated_at',
  tasks:
    'id,user_id,title,done,due,timer_mins,trashed_at,deleted,deleted_at,created_at,updated_at',
  highlights:
    'id,user_id,translation,book,chapter,verse,color,note,deleted,deleted_at,created_at,updated_at',
  plans:
    'id,user_id,type,scope,days,start,done,title,description,plan_days,deleted,deleted_at,created_at,updated_at',
  activity: 'id,user_id,day,bits,deleted,deleted_at,created_at,updated_at',
}

function quoteFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export function buildCursorFilter(cursor: SyncCursor): string {
  const u = quoteFilterValue(cursor.u)
  const id = quoteFilterValue(cursor.id)
  return `updated_at.gt.${u},and(updated_at.eq.${u},id.gt.${id})`
}

/**
 * Supabase implementation of the sync backend. Every table read is scoped with
 * `.eq('user_id', userId)` in addition to RLS; there is no whole-table select.
 */
export function createSupabaseBackend(client: SupabaseClient): SyncBackend {
  return {
    async pullPage(table, userId, cursor, limit) {
      let query = client
        .from(table)
        .select(REMOTE_COLUMNS[table])
        .eq('user_id', userId)
      if (cursor) query = query.or(buildCursorFilter(cursor))
      const { data, error } = await query
        .order('updated_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(limit)
      if (error) throw new Error(`${table}: ${error.message}`)
      return (data ?? []) as unknown as Record<string, unknown>[]
    },

    async upsert(table, row) {
      const { data, error } = await client
        .from(table)
        .upsert(row, { onConflict: 'user_id,id' })
        .select(REMOTE_COLUMNS[table])
        .single()
      if (error) throw new Error(`${table}: ${error.message}`)
      return data as unknown as Record<string, unknown>
    },

    async uploadAttachment(path, blob, contentType) {
      const { error } = await client.storage
        .from('attachments')
        .upload(path, blob, { contentType, upsert: true })
      if (error) throw new Error(`attachment: ${error.message}`)
    },

    async deleteAttachment(path) {
      const { error } = await client.storage.from('attachments').remove([path])
      if (error) throw new Error(`attachment: ${error.message}`)
    },
  }
}

/** Fetch an attachment stored in Supabase Storage (used when a note arrives from another device). */
export async function downloadRemoteAttachment(
  client: SupabaseClient,
  path: string,
): Promise<Blob> {
  const { data, error } = await client.storage.from('attachments').download(path)
  if (error || !data) throw new Error(error?.message || 'Attachment could not be downloaded')
  return data
}
