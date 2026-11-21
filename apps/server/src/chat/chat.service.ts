import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AgentService, PromptVersion } from '../agent/agent.service.js';
import { ClaudeService } from '../claude/claude.service.js';
import { extractMatchResult, RESULT_FOOTER, StreamFilter } from '../claude/match-result.js';
import { DbService, toIso } from '../db/db.service.js';
import { MatchesService, PredictionDto } from '../matches/matches.service.js';

interface SessionRow {
  id: number;
  claude_session_id: string;
  started: number;
  prompt_version_id: number;
  match_id: number | null;
  created_at: string;
}

interface MessageRow {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface MessageDto {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface ChatSummaryDto {
  id: number;
  title: string;
  createdAt: string;
  promptVersion: { id: number; version: number; model: string };
  prediction: PredictionDto | null;
}

export interface ChatDto extends ChatSummaryDto {
  messages: MessageDto[];
}

export type ChatStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; message: MessageDto; chat: ChatSummaryDto }
  | { type: 'error'; message: string };

const toMessage = (m: MessageRow): MessageDto => ({
  id: m.id,
  role: m.role,
  content: m.content,
  createdAt: toIso(m.created_at),
});

@Injectable()
export class ChatService {
  /** Sesje, w których właśnie trwa odpowiedź (jedno wywołanie claude na sesję naraz). */
  private readonly busy = new Set<number>();

  constructor(
    private readonly db: DbService,
    private readonly agent: AgentService,
    private readonly claude: ClaudeService,
    private readonly matches: MatchesService,
  ) {}

  create(promptVersionId?: number): ChatSummaryDto {
    const version = promptVersionId ? this.agent.get(promptVersionId) : this.agent.getActive();
    const id = this.db.run(
      'INSERT INTO chat_sessions (claude_session_id, prompt_version_id) VALUES (?, ?)',
      randomUUID(),
      version.id,
    ).lastInsertRowid;
    return this.summary(this.session(id), version);
  }

  list(): ChatSummaryDto[] {
    const versions = new Map(this.agent.list().map((v) => [v.id, v]));
    return this.db
      .all<SessionRow>('SELECT * FROM chat_sessions ORDER BY id DESC')
      .map((s) => this.summary(s, versions.get(s.prompt_version_id)!));
  }

  get(id: number): ChatDto {
    const session = this.session(id);
    const messages = this.db
      .all<MessageRow>('SELECT * FROM messages WHERE session_id = ? ORDER BY id', id)
      .map(toMessage);
    return { ...this.summary(session, this.agent.get(session.prompt_version_id)), messages };
  }

  async *send(id: number, content: string, signal: AbortSignal): AsyncGenerator<ChatStreamEvent> {
    const text = content?.trim();
    if (!text) throw new BadRequestException('Wiadomość nie może być pusta');

    const session = this.session(id);
    const version = this.agent.get(session.prompt_version_id);
    if (this.busy.has(id)) throw new BadRequestException('Agent wciąż odpowiada w tej sesji');

    this.busy.add(id);
    try {
      this.db.run("INSERT INTO messages (session_id, role, content) VALUES (?, 'user', ?)", id, text);

      const filter = new StreamFilter();
      let full = '';
      try {
        for await (const event of this.claude.run({
          prompt: text,
          systemPrompt: `${version.content}\n${RESULT_FOOTER}`,
          model: version.model,
          claudeSessionId: session.claude_session_id,
          resume: session.started === 1,
          signal,
        })) {
          full += event.text;
          const safe = filter.push(event.text);
          if (safe) yield { type: 'delta', text: safe };
        }
      } catch (error) {
        // pierwsze wywołanie nie powiodło się - następnym razem użyjemy nowego id sesji Claude
        if (session.started === 0) {
          this.db.run('UPDATE chat_sessions SET claude_session_id = ? WHERE id = ?', randomUUID(), id);
        }
        if (signal.aborted) return;
        yield { type: 'error', message: error instanceof Error ? error.message : String(error) };
        return;
      }

      const { cleanText, result } = extractMatchResult(full);
      const reply = cleanText || '(pusta odpowiedź)';
      const messageId = this.db.run(
        "INSERT INTO messages (session_id, role, content) VALUES (?, 'assistant', ?)",
        id,
        reply,
      ).lastInsertRowid;
      this.db.run('UPDATE chat_sessions SET started = 1 WHERE id = ?', id);
      if (result) this.matches.recordResult(id, version.id, result);

      const message = this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', messageId)!;
      yield { type: 'done', message: toMessage(message), chat: this.summary(this.session(id), version) };
    } finally {
      this.busy.delete(id);
    }
  }

  private session(id: number): SessionRow {
    const row = this.db.get<SessionRow>('SELECT * FROM chat_sessions WHERE id = ?', id);
    if (!row) throw new NotFoundException(`Nie ma czatu ${id}`);
    return row;
  }

  private summary(session: SessionRow, version: PromptVersion): ChatSummaryDto {
    const match = session.match_id
      ? this.db.get<{ home: string; away: string }>('SELECT home, away FROM matches WHERE id = ?', session.match_id)
      : undefined;
    const firstUser = this.db.get<{ content: string }>(
      "SELECT content FROM messages WHERE session_id = ? AND role = 'user' ORDER BY id LIMIT 1",
      session.id,
    );
    const title = match
      ? `${match.home} – ${match.away}`
      : firstUser
        ? firstUser.content.slice(0, 60)
        : 'Nowy czat';

    return {
      id: session.id,
      title,
      createdAt: toIso(session.created_at),
      promptVersion: { id: version.id, version: version.version, model: version.model },
      prediction: this.matches.getPrediction(session.id),
    };
  }
}
