import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DbService } from './db.service.js';

describe('DbService migration', () => {
  it('przenosi model z wersji promptu do sesji czatu', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bet-ai-'));
    const path = join(dir, 'old.sqlite');

    // stary schemat: model w prompt_versions, brak modelu w chat_sessions
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE prompt_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL UNIQUE,
        content TEXT NOT NULL, model TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE chat_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, claude_session_id TEXT NOT NULL,
        started INTEGER NOT NULL DEFAULT 0, prompt_version_id INTEGER NOT NULL, match_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO prompt_versions (version, content, model, is_active) VALUES (1, 'p1', 'sonnet', 0), (2, 'p2', 'haiku', 1);
      INSERT INTO chat_sessions (claude_session_id, prompt_version_id) VALUES ('a', 1), ('b', 2);
    `);
    old.close();

    process.env.DB_PATH = path;
    const db = new DbService();
    try {
      expect(db.all('SELECT model FROM chat_sessions ORDER BY id')).toEqual([
        { model: 'claude-sonnet-5-5' },
        { model: 'claude-haiku-5-5' },
      ]);
      expect(db.all<{ name: string }>("SELECT name FROM pragma_table_info('prompt_versions')").map((c) => c.name)).not.toContain('model');
      expect(db.get('SELECT content FROM prompt_versions WHERE is_active = 1')).toEqual({ content: 'p2' });
    } finally {
      db.onModuleDestroy();
      rmSync(dir, { recursive: true });
    }
  });
});
