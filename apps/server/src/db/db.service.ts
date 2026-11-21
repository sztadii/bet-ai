import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS prompt_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version INTEGER NOT NULL UNIQUE,
  content TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_key TEXT NOT NULL UNIQUE,
  home TEXT NOT NULL,
  away TEXT NOT NULL,
  competition TEXT,
  kickoff_date TEXT,
  actual_outcome TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  claude_session_id TEXT NOT NULL,
  started INTEGER NOT NULL DEFAULT 0,
  model TEXT NOT NULL DEFAULT 'claude-opus-5-5',
  prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id),
  match_id INTEGER REFERENCES matches(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL UNIQUE REFERENCES chat_sessions(id) ON DELETE CASCADE,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id),
  pick TEXT,
  score TEXT,
  confidence INTEGER,
  summary TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly db: DatabaseSync;

  constructor() {
    const configured = process.env.DB_PATH ?? '../../data/bet-ai.sqlite';
    const path = configured === ':memory:' ? configured : resolve(configured);
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Model był kiedyś częścią wersji promptu - teraz należy do sesji czatu. */
  private migrate() {
    const columns = (table: string) =>
      this.all<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name);

    if (!columns('chat_sessions').includes('model')) {
      this.db.exec("ALTER TABLE chat_sessions ADD COLUMN model TEXT NOT NULL DEFAULT 'claude-opus-5-5'");
      if (columns('prompt_versions').includes('model')) {
        this.db.exec(`UPDATE chat_sessions SET model = COALESCE((
          SELECT CASE v.model
            WHEN 'sonnet' THEN 'claude-sonnet-5-5'
            WHEN 'haiku' THEN 'claude-haiku-5-5'
            WHEN 'opus' THEN 'claude-opus-5-5'
            ELSE v.model END
          FROM prompt_versions v WHERE v.id = chat_sessions.prompt_version_id), 'claude-opus-5-5')`);
      }
    }
    if (columns('prompt_versions').includes('model')) {
      this.db.exec('ALTER TABLE prompt_versions DROP COLUMN model');
    }
  }

  all<T>(sql: string, ...params: SqlParam[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: SqlParam[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: SqlParam[]): { lastInsertRowid: number; changes: number } {
    const r = this.db.prepare(sql).run(...params);
    return { lastInsertRowid: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  onModuleDestroy() {
    this.db.close();
  }
}

export type SqlParam = string | number | null;

/** SQLite zwraca czas UTC bez strefy ("2026-01-01 12:00:00") - zamieniamy na ISO. */
export function toIso(sqliteTime: string): string {
  return `${sqliteTime.replace(' ', 'T')}Z`;
}
