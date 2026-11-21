import {
	BadRequestException,
	ConflictException,
	Injectable,
	NotFoundException,
	OnModuleInit,
} from '@nestjs/common'
import { DbService, toIso } from '../db/db.service.js'

const DEFAULT_PROMPT = `You are a football match analyst. The user gives you a match to analyze, and your task is to predict the most likely outcome.

Analysis steps:
1. Pin down exactly which match is meant (teams, competition, date). If anything is missing, ask.
2. Search the web for the current form of both teams (last 5-6 matches), the league table and the head-to-head record.
3. Check absences (injuries, suspensions), expected line-ups and context (stakes, fatigue, fixture congestion).
4. Weigh home advantage and the difference in team quality.
5. Name the most important factors and settle on a pick (1/X/2), a predicted score and a confidence level. The app shows the verdict separately, so do not write a verdict section yourself.

Answer in the language the user writes in (English if you cannot tell), concisely and concretely. If the user gives new information, say what changed and update your verdict.`

interface VersionRow {
	id: number
	version: number
	content: string
	is_active: number
	created_at: string
	chat_count: number
}

export interface PromptVersion {
	id: number
	version: number
	content: string
	isActive: boolean
	createdAt: string
	/** How many chats use this version (a version in use cannot be deleted). */
	chatCount: number
}

function toVersion(row: VersionRow): PromptVersion {
	return {
		id: row.id,
		version: row.version,
		content: row.content,
		isActive: row.is_active === 1,
		createdAt: toIso(row.created_at),
		chatCount: row.chat_count,
	}
}

const SELECT_VERSION = `SELECT v.*,
  (SELECT COUNT(*) FROM chat_sessions s WHERE s.prompt_version_id = v.id) AS chat_count
  FROM prompt_versions v`

@Injectable()
export class AgentService implements OnModuleInit {
	constructor(private readonly db: DbService) {}

	onModuleInit() {
		if (!this.db.get('SELECT id FROM prompt_versions LIMIT 1')) {
			this.create(DEFAULT_PROMPT)
		}
	}

	list(): PromptVersion[] {
		return this.db
			.all<VersionRow>(`${SELECT_VERSION} ORDER BY v.version DESC`)
			.map(toVersion)
	}

	get(id: number): PromptVersion {
		const row = this.db.get<VersionRow>(`${SELECT_VERSION} WHERE v.id = ?`, id)
		if (!row) throw new NotFoundException(`Prompt version ${id} not found`)
		return toVersion(row)
	}

	getActive(): PromptVersion {
		const row = this.db.get<VersionRow>(
			`${SELECT_VERSION} WHERE v.is_active = 1`,
		)
		if (!row) throw new NotFoundException('No active prompt version')
		return toVersion(row)
	}

	/** A new version (next number) - active right away. The content may come from another version or from scratch. */
	create(content: string): PromptVersion {
		const trimmed = this.clean(content)

		const id = this.db.transaction(() => {
			const next = this.db.get<{ next: number }>(
				'SELECT COALESCE(MAX(version), 0) + 1 AS next FROM prompt_versions',
			)!.next
			this.db.run('UPDATE prompt_versions SET is_active = 0')
			return this.db.run(
				'INSERT INTO prompt_versions (version, content, is_active) VALUES (?, ?, 1)',
				next,
				trimmed,
			).lastInsertRowid
		})
		return this.get(id)
	}

	/** Changes the content of an existing version in place: the number and active state stay, chats on it use the new content. */
	update(id: number, content: string): PromptVersion {
		const trimmed = this.clean(content)
		this.get(id)
		this.db.run(
			'UPDATE prompt_versions SET content = ? WHERE id = ?',
			trimmed,
			id,
		)
		return this.get(id)
	}

	/** Deletes a version that no chat uses (e.g. a trial one). The active version cannot be deleted. */
	remove(id: number): void {
		const version = this.get(id)
		if (version.isActive)
			throw new ConflictException(
				"The active version can't be deleted. Activate another one first",
			)
		if (version.chatCount > 0)
			throw new ConflictException(
				`v${version.version} is used by ${version.chatCount} ${version.chatCount === 1 ? 'chat' : 'chats'}, so it can't be deleted`,
			)
		this.db.run('DELETE FROM prompt_versions WHERE id = ?', id)
	}

	private clean(content: string): string {
		const trimmed = content?.trim()
		if (!trimmed) throw new BadRequestException('Prompt cannot be empty')
		return trimmed
	}

	activate(id: number): PromptVersion {
		this.get(id)
		this.db.transaction(() => {
			this.db.run('UPDATE prompt_versions SET is_active = 0')
			this.db.run('UPDATE prompt_versions SET is_active = 1 WHERE id = ?', id)
		})
		return this.get(id)
	}
}
