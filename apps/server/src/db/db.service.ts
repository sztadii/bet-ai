import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Injectable, OnModuleDestroy } from '@nestjs/common'

/** Chats have UUID ids (not increasing numbers), so URLs don't "bloat" after deleting chats. */
const CHAT_SCHEMA = `
CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  claude_session_id TEXT NOT NULL,
  started INTEGER NOT NULL DEFAULT 0,
  model TEXT NOT NULL DEFAULT 'claude-opus-5-5',
  prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id),
  match_id INTEGER REFERENCES matches(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL UNIQUE REFERENCES chat_sessions(id) ON DELETE CASCADE,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id),
  pick TEXT,
  score TEXT,
  confidence INTEGER,
  summary TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`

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

${CHAT_SCHEMA}`

@Injectable()
export class DbService implements OnModuleDestroy {
	readonly db: DatabaseSync

	constructor() {
		const configured = process.env.DB_PATH ?? '../../data/bet-ai.sqlite'
		const path = configured === ':memory:' ? configured : resolve(configured)
		if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
		this.db = new DatabaseSync(path)
		this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
		this.db.exec(SCHEMA)
		this.migrate()
		this.migrateChatIdsToUuid()
	}

	/** The model used to be part of the prompt version - now it belongs to the chat session. */
	private migrate() {
		const columns = (table: string) =>
			this.all<{ name: string }>(
				`SELECT name FROM pragma_table_info('${table}')`,
			).map((c) => c.name)

		if (!columns('chat_sessions').includes('model')) {
			this.db.exec(
				"ALTER TABLE chat_sessions ADD COLUMN model TEXT NOT NULL DEFAULT 'claude-opus-5-5'",
			)
			if (columns('prompt_versions').includes('model')) {
				this.db.exec(`UPDATE chat_sessions SET model = COALESCE((
          SELECT CASE v.model
            WHEN 'sonnet' THEN 'claude-sonnet-5-5'
            WHEN 'haiku' THEN 'claude-haiku-5-5'
            WHEN 'opus' THEN 'claude-opus-5-5'
            ELSE v.model END
          FROM prompt_versions v WHERE v.id = chat_sessions.prompt_version_id), 'claude-opus-5-5')`)
			}
		}
		if (columns('prompt_versions').includes('model')) {
			this.db.exec('ALTER TABLE prompt_versions DROP COLUMN model')
		}
	}

	/**
	 * Chats had numeric ids (AUTOINCREMENT grew forever, e.g. /chat/16 with a single chat).
	 * We rebuild the tables while keeping the data: every chat gets a UUID, and messages and predictions
	 * point to the new id.
	 */
	private migrateChatIdsToUuid() {
		const idType = this.get<{ type: string }>(
			"SELECT type FROM pragma_table_info('chat_sessions') WHERE name = 'id'",
		)?.type
		if (idType?.toUpperCase() !== 'INTEGER') return

		// foreign keys are disabled outside the transaction (PRAGMA inside a transaction does nothing)
		this.db.exec('PRAGMA foreign_keys = OFF')
		try {
			this.transaction(() => {
				this.db.exec(`
          ALTER TABLE messages RENAME TO messages_old;
          ALTER TABLE predictions RENAME TO predictions_old;
          ALTER TABLE chat_sessions RENAME TO chat_sessions_old;
          CREATE TEMP TABLE chat_id_map (old_id INTEGER PRIMARY KEY, new_id TEXT NOT NULL);`)
				this.db.exec(CHAT_SCHEMA)

				const addMapping = this.db.prepare(
					'INSERT INTO chat_id_map (old_id, new_id) VALUES (?, ?)',
				)
				for (const { id } of this.all<{ id: number }>(
					'SELECT id FROM chat_sessions_old ORDER BY id',
				))
					addMapping.run(id, randomUUID())

				// the insertion order (ORDER BY) preserves the order in which chats were created (rowid)
				this.db.exec(`
          INSERT INTO chat_sessions (id, claude_session_id, started, model, prompt_version_id, match_id, created_at)
            SELECT m.new_id, o.claude_session_id, o.started, o.model, o.prompt_version_id, o.match_id, o.created_at
            FROM chat_sessions_old o JOIN chat_id_map m ON m.old_id = o.id ORDER BY o.id;
          INSERT INTO messages (id, session_id, role, content, created_at)
            SELECT o.id, m.new_id, o.role, o.content, o.created_at
            FROM messages_old o JOIN chat_id_map m ON m.old_id = o.session_id ORDER BY o.id;
          INSERT INTO predictions (id, session_id, match_id, prompt_version_id, pick, score, confidence, summary, updated_at)
            SELECT o.id, m.new_id, o.match_id, o.prompt_version_id, o.pick, o.score, o.confidence, o.summary, o.updated_at
            FROM predictions_old o JOIN chat_id_map m ON m.old_id = o.session_id ORDER BY o.id;
          DROP TABLE messages_old;
          DROP TABLE predictions_old;
          DROP TABLE chat_sessions_old;
          DROP TABLE chat_id_map;`)

				if (this.all('PRAGMA foreign_key_check').length > 0)
					throw new Error('Chat id migration left broken foreign keys')
			})
		} finally {
			this.db.exec('PRAGMA foreign_keys = ON')
		}
	}

	all<T>(sql: string, ...params: SqlParam[]): T[] {
		return this.db.prepare(sql).all(...params) as T[]
	}

	get<T>(sql: string, ...params: SqlParam[]): T | undefined {
		return this.db.prepare(sql).get(...params) as T | undefined
	}

	run(
		sql: string,
		...params: SqlParam[]
	): { lastInsertRowid: number; changes: number } {
		const r = this.db.prepare(sql).run(...params)
		return {
			lastInsertRowid: Number(r.lastInsertRowid),
			changes: Number(r.changes),
		}
	}

	transaction<T>(fn: () => T): T {
		this.db.exec('BEGIN')
		try {
			const result = fn()
			this.db.exec('COMMIT')
			return result
		} catch (error) {
			this.db.exec('ROLLBACK')
			throw error
		}
	}

	onModuleDestroy() {
		this.db.close()
	}
}

export type SqlParam = string | number | null

/** SQLite returns UTC time without a zone ("2026-01-01 12:00:00") - we convert it to ISO. */
export function toIso(sqliteTime: string): string {
	return `${sqliteTime.replace(' ', 'T')}Z`
}
