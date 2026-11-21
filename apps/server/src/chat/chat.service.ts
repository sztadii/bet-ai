import { randomUUID } from 'node:crypto'
import {
	BadRequestException,
	ConflictException,
	Injectable,
	NotFoundException,
	OnModuleDestroy,
} from '@nestjs/common'
import { AgentService, PromptVersion } from '../agent/agent.service.js'
import { ClaudeService } from '../claude/claude.service.js'
import {
	extractMatchResult,
	RESULT_FOOTER,
	StreamFilter,
} from '../claude/match-result.js'
import { DEFAULT_MODEL, isValidModel, MODELS } from '../claude/models.js'
import { DbService, toIso } from '../db/db.service.js'
import { MatchesService, PredictionDto } from '../matches/matches.service.js'
import { ChatRun } from './chat-run.js'

interface SessionRow {
	id: string
	claude_session_id: string
	started: number
	model: string
	prompt_version_id: number
	match_id: number | null
	created_at: string
}

interface MessageRow {
	id: number
	role: 'user' | 'assistant'
	content: string
	created_at: string
}

export interface MessageDto {
	id: number
	role: 'user' | 'assistant'
	content: string
	createdAt: string
}

export interface ChatSummaryDto {
	id: string
	title: string
	createdAt: string
	/** once the first message is sent, the prompt version and model are locked */
	locked: boolean
	/** the agent is answering right now (you can attach to the answer via GET /chats/:id/stream) */
	running: boolean
	promptVersion: { id: number; version: number; model: string }
	prediction: PredictionDto | null
}

export interface ChatDto extends ChatSummaryDto {
	messages: MessageDto[]
}

export type ChatStreamEvent =
	| { type: 'delta'; text: string }
	| { type: 'done'; message: MessageDto; chat: ChatSummaryDto }
	| { type: 'error'; message: string }

const toMessage = (m: MessageRow): MessageDto => ({
	id: m.id,
	role: m.role,
	content: m.content,
	createdAt: toIso(m.created_at),
})

@Injectable()
export class ChatService implements OnModuleDestroy {
	/** Sessions with an answer in progress (one claude call per session at a time). */
	private readonly runs = new Map<string, ChatRun>()

	constructor(
		private readonly db: DbService,
		private readonly agent: AgentService,
		private readonly claude: ClaudeService,
		private readonly matches: MatchesService,
	) {}

	create(
		options: { promptVersionId?: number; model?: string } = {},
	): ChatSummaryDto {
		const version = options.promptVersionId
			? this.agent.get(options.promptVersionId)
			: this.agent.getActive()
		const model = options.model ?? DEFAULT_MODEL
		this.assertModel(model)

		const id = randomUUID()
		this.db.run(
			'INSERT INTO chat_sessions (id, claude_session_id, prompt_version_id, model) VALUES (?, ?, ?, ?)',
			id,
			randomUUID(),
			version.id,
			model,
		)
		return this.summary(this.session(id), version)
	}

	/** The prompt version and model can only be changed while the chat has no messages. */
	update(
		id: string,
		patch: { promptVersionId?: number; model?: string },
	): ChatSummaryDto {
		const session = this.session(id)
		if (this.isLocked(id)) {
			throw new ConflictException(
				'The agent cannot be changed after the first message',
			)
		}

		const version = patch.promptVersionId
			? this.agent.get(patch.promptVersionId)
			: this.agent.get(session.prompt_version_id)
		const model = patch.model ?? session.model
		this.assertModel(model)

		this.db.run(
			'UPDATE chat_sessions SET prompt_version_id = ?, model = ? WHERE id = ?',
			version.id,
			model,
			id,
		)
		return this.summary(this.session(id), version)
	}

	list(): ChatSummaryDto[] {
		const versions = new Map(this.agent.list().map((v) => [v.id, v]))
		return this.db
			.all<SessionRow>('SELECT * FROM chat_sessions ORDER BY rowid DESC')
			.map((s) => this.summary(s, versions.get(s.prompt_version_id)!))
	}

	get(id: string): ChatDto {
		const session = this.session(id)
		const messages = this.db
			.all<MessageRow>(
				'SELECT * FROM messages WHERE session_id = ? ORDER BY id',
				id,
			)
			.map(toMessage)
		return {
			...this.summary(session, this.agent.get(session.prompt_version_id)),
			messages,
		}
	}

	/**
	 * Deletes a chat together with its messages and prediction (cascaded in the database). The match
	 * disappears with its last prediction, so no empty rows are left in Matches or the statistics.
	 */
	remove(id: string): void {
		const session = this.session(id)
		if (this.runs.has(id))
			throw new ConflictException('The agent is still answering in this chat')

		this.db.transaction(() => {
			this.db.run('DELETE FROM chat_sessions WHERE id = ?', id)
			if (session.match_id) this.matches.removeIfOrphaned(session.match_id)
		})
	}

	/**
	 * Saves the user's message and runs the agent IN THE BACKGROUND. The answer is not tied to the HTTP
	 * connection: closing the tab or refreshing the page does not interrupt it, and you can attach to a
	 * run in progress again (`activeRun`). Validation errors are thrown right away, before the agent starts.
	 */
	start(id: string, content: string): ChatRun {
		const text = content?.trim()
		if (!text) throw new BadRequestException('Message cannot be empty')

		const session = this.session(id)
		const version = this.agent.get(session.prompt_version_id)
		if (this.runs.has(id))
			throw new BadRequestException('The agent is still answering in this chat')

		const userMessageId = this.db.run(
			"INSERT INTO messages (session_id, role, content) VALUES (?, 'user', ?)",
			id,
			text,
		).lastInsertRowid

		const run = new ChatRun(id)
		this.runs.set(id, run)
		void this.execute(run, session, version, text, userMessageId)
		return run
	}

	/** The agent's answer in progress in this chat (or `undefined` when the agent is idle). */
	activeRun(id: string): ChatRun | undefined {
		this.session(id)
		return this.runs.get(id)
	}

	onModuleDestroy() {
		for (const run of this.runs.values()) run.abort.abort()
	}

	private async execute(
		run: ChatRun,
		session: SessionRow,
		version: PromptVersion,
		text: string,
		userMessageId: number,
	): Promise<void> {
		const id = session.id
		const filter = new StreamFilter()
		let full = ''

		try {
			try {
				for await (const event of this.claude.run({
					prompt: text,
					systemPrompt: `${version.content}\n${RESULT_FOOTER}`,
					model: session.model,
					claudeSessionId: session.claude_session_id,
					resume: session.started === 1,
					signal: run.abort.signal,
				})) {
					full += event.text
					const safe = filter.push(event.text)
					if (safe) run.emit({ type: 'delta', text: safe })
				}
			} catch (error) {
				// the first message failed - the chat goes back to "empty" (the agent can be changed again),
				// and next time we use a new Claude session id
				if (session.started === 0) {
					this.db.run('DELETE FROM messages WHERE id = ?', userMessageId)
					this.db.run(
						'UPDATE chat_sessions SET claude_session_id = ? WHERE id = ?',
						randomUUID(),
						id,
					)
				}
				throw error
			}

			const { cleanText, result } = extractMatchResult(full)
			const reply = cleanText || '(empty response)'
			const messageId = this.db.run(
				"INSERT INTO messages (session_id, role, content) VALUES (?, 'assistant', ?)",
				id,
				reply,
			).lastInsertRowid
			this.db.run('UPDATE chat_sessions SET started = 1 WHERE id = ?', id)
			if (result) this.matches.recordResult(id, version.id, result)

			const message = this.db.get<MessageRow>(
				'SELECT * FROM messages WHERE id = ?',
				messageId,
			)!
			// the run leaves the map BEFORE the "done" event, so `running` in the summary is already false
			this.runs.delete(id)
			run.emit({
				type: 'done',
				message: toMessage(message),
				chat: this.summary(this.session(id), version),
			})
		} catch (error) {
			this.runs.delete(id)
			run.emit({
				type: 'error',
				message: error instanceof Error ? error.message : String(error),
			})
		}
	}

	private isLocked(sessionId: string): boolean {
		return !!this.db.get(
			'SELECT 1 FROM messages WHERE session_id = ? LIMIT 1',
			sessionId,
		)
	}

	private assertModel(model: string) {
		if (!isValidModel(model)) {
			throw new BadRequestException(
				`Model must be one of: ${MODELS.map((m) => m.id).join(', ')}`,
			)
		}
	}

	private session(id: string): SessionRow {
		const row = this.db.get<SessionRow>(
			'SELECT * FROM chat_sessions WHERE id = ?',
			id,
		)
		if (!row) throw new NotFoundException(`Chat ${id} not found`)
		return row
	}

	private summary(session: SessionRow, version: PromptVersion): ChatSummaryDto {
		const match = session.match_id
			? this.db.get<{ home: string; away: string }>(
					'SELECT home, away FROM matches WHERE id = ?',
					session.match_id,
				)
			: undefined
		const firstUser = this.db.get<{ content: string }>(
			"SELECT content FROM messages WHERE session_id = ? AND role = 'user' ORDER BY id LIMIT 1",
			session.id,
		)
		const title = match
			? `${match.home} – ${match.away}`
			: firstUser
				? firstUser.content.slice(0, 60)
				: 'New chat'

		return {
			id: session.id,
			title,
			createdAt: toIso(session.created_at),
			locked: this.isLocked(session.id),
			running: this.runs.has(session.id),
			promptVersion: {
				id: version.id,
				version: version.version,
				model: session.model,
			},
			prediction: this.matches.getPrediction(session.id),
		}
	}
}
