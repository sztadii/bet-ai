import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DbService } from './db.service.js'

describe('DbService migration', () => {
	it('moves the model from the prompt version to the chat session', () => {
		const dir = mkdtempSync(join(tmpdir(), 'bet-ai-'))
		const path = join(dir, 'old.sqlite')

		// old schema: model in prompt_versions, no model in chat_sessions
		const old = new DatabaseSync(path)
		old.exec(`
      CREATE TABLE prompt_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL UNIQUE,
        content TEXT NOT NULL, model TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE chat_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, claude_session_id TEXT NOT NULL,
        started INTEGER NOT NULL DEFAULT 0, prompt_version_id INTEGER NOT NULL, match_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO prompt_versions (version, content, model, is_active) VALUES (1, 'p1', 'sonnet', 0), (2, 'p2', 'haiku', 1);
      INSERT INTO chat_sessions (claude_session_id, prompt_version_id) VALUES ('a', 1), ('b', 2);
    `)
		old.close()

		process.env.DB_PATH = path
		const db = new DbService()
		try {
			expect(db.all('SELECT model FROM chat_sessions ORDER BY rowid')).toEqual([
				{ model: 'claude-sonnet-5-5' },
				{ model: 'claude-haiku-5-5' },
			])
			expect(
				db
					.all<{ name: string }>(
						"SELECT name FROM pragma_table_info('prompt_versions')",
					)
					.map((c) => c.name),
			).not.toContain('model')
			expect(
				db.get('SELECT content FROM prompt_versions WHERE is_active = 1'),
			).toEqual({ content: 'p2' })
		} finally {
			db.onModuleDestroy()
			rmSync(dir, { recursive: true })
		}
	})

	it('turns numeric chat ids into UUIDs and keeps the messages and predictions', () => {
		const dir = mkdtempSync(join(tmpdir(), 'bet-ai-'))
		const path = join(dir, 'old-ids.sqlite')

		// schema from before UUIDs: chat ids are increasing numbers (with "gaps" left by deleted chats)
		const old = new DatabaseSync(path)
		old.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE prompt_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL UNIQUE,
        content TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE matches (id INTEGER PRIMARY KEY AUTOINCREMENT, match_key TEXT NOT NULL UNIQUE, home TEXT NOT NULL,
        away TEXT NOT NULL, competition TEXT, kickoff_date TEXT, actual_outcome TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE chat_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, claude_session_id TEXT NOT NULL,
        started INTEGER NOT NULL DEFAULT 0, model TEXT NOT NULL DEFAULT 'claude-opus-5-5',
        prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id), match_id INTEGER REFERENCES matches(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE predictions (id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL UNIQUE REFERENCES chat_sessions(id) ON DELETE CASCADE,
        match_id INTEGER NOT NULL REFERENCES matches(id), prompt_version_id INTEGER NOT NULL REFERENCES prompt_versions(id),
        pick TEXT, score TEXT, confidence INTEGER, summary TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')));

      INSERT INTO prompt_versions (id, version, content, is_active) VALUES (1, 1, 'p1', 1);
      INSERT INTO matches (id, match_key, home, away) VALUES (1, 'a|b|', 'A', 'B');
      INSERT INTO chat_sessions (id, claude_session_id, prompt_version_id, match_id) VALUES (15, 'older', 1, NULL), (16, 'newer', 1, 1);
      INSERT INTO messages (session_id, role, content) VALUES (16, 'user', 'hi'), (16, 'assistant', 'hello'), (15, 'user', 'x');
      INSERT INTO predictions (session_id, match_id, prompt_version_id, pick, score, confidence) VALUES (16, 1, 1, '1', '2:1', 60);
    `)
		old.close()

		process.env.DB_PATH = path
		const db = new DbService()
		try {
			const sessions = db.all<{ id: string; claude_session_id: string }>(
				'SELECT id, claude_session_id FROM chat_sessions ORDER BY rowid',
			)
			expect(sessions.map((s) => s.claude_session_id)).toEqual([
				'older',
				'newer',
			])
			for (const { id } of sessions)
				expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/)

			// messages and the prediction point to the new id of the right chat
			const newer = sessions[1].id
			expect(
				db.all(
					'SELECT role, content FROM messages WHERE session_id = ? ORDER BY id',
					newer,
				),
			).toEqual([
				{ role: 'user', content: 'hi' },
				{ role: 'assistant', content: 'hello' },
			])
			expect(
				db.get(
					'SELECT pick, score FROM predictions WHERE session_id = ?',
					newer,
				),
			).toEqual({ pick: '1', score: '2:1' })

			expect(db.all('PRAGMA foreign_key_check')).toEqual([])
			expect(
				db.get<{ type: string }>(
					"SELECT type FROM pragma_table_info('chat_sessions') WHERE name = 'id'",
				)?.type,
			).toBe('TEXT')
		} finally {
			db.onModuleDestroy()
			rmSync(dir, { recursive: true })
		}
	})
})
