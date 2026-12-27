import type { SyncedTableName } from '../db/types'

export interface SyncCursor {
  /** Server `updated_at` of the last row seen, ISO string. */
  u: string
  /** Row id, used to break ties when many rows share the same server timestamp. */
  id: string
}

export interface SyncBackend {
  /**
   * Fetch one page of rows for a table belonging to `userId`, ordered by
   * (updated_at, id), strictly after the cursor. Must filter by `user_id`.
   */
  pullPage(
    table: SyncedTableName,
    userId: string,
    cursor: SyncCursor | null,
    limit: number,
  ): Promise<Record<string, unknown>[]>
  /** Upsert one row (by user_id,id) and return the server's stored row (with server timestamps). */
  upsert(table: SyncedTableName, row: Record<string, unknown>): Promise<Record<string, unknown>>
  uploadAttachment?(path: string, blob: Blob, contentType: string): Promise<void>
  deleteAttachment?(path: string): Promise<void>
}
