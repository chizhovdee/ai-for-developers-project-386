import type { DatabaseSync } from 'node:sqlite';
import { OperationFailure } from '../failures.js';
import { isMeetingTypeCodeTaken } from './storage-errors.js';

export type MeetingType = {
  id: number;
  code: string;
  name: string;
  description: string;
  durationMinutes: number;
};
export type StoredMeetingType = MeetingType & { deleted: number };
const columns = 'id, code, name, description, durationMinutes';

// Repositories use the caller's connection/transaction; they never acquire a lock.
export function listActive(db: DatabaseSync) {
  return db
    .prepare(`SELECT ${columns} FROM meeting_types WHERE deleted = 0 ORDER BY id`)
    .all() as MeetingType[];
}

export function findById(db: DatabaseSync, id: number) {
  return db.prepare(`SELECT ${columns}, deleted FROM meeting_types WHERE id = ?`).get(id) as
    | StoredMeetingType
    | undefined;
}

export function findByCode(db: DatabaseSync, code: string) {
  return db.prepare(`SELECT ${columns}, deleted FROM meeting_types WHERE code = ?`).get(code) as
    | StoredMeetingType
    | undefined;
}

export function insert(db: DatabaseSync, input: Omit<MeetingType, 'id'>): MeetingType {
  try {
    const result = db
      .prepare(
        'INSERT INTO meeting_types (code, name, description, durationMinutes) VALUES (?, ?, ?, ?)',
      )
      .run(input.code, input.name, input.description, input.durationMinutes);
    return db
      .prepare(`SELECT ${columns} FROM meeting_types WHERE id = ?`)
      .get(result.lastInsertRowid) as MeetingType;
  } catch (error) {
    if (isMeetingTypeCodeTaken(error)) {
      throw new OperationFailure('conflict', 'MEETING_TYPE_CODE_TAKEN', 'Этот код уже занят', [
        { field: 'code', message: 'Этот код уже занят' },
      ]);
    }
    throw error;
  }
}

export function markDeleted(db: DatabaseSync, id: number) {
  db.prepare('UPDATE meeting_types SET deleted = 1 WHERE id = ?').run(id);
}
