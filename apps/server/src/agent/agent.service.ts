import {
	BadRequestException,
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
5. Give a pick (1/X/2), a predicted score and a confidence level, and name the most important factors in your reasoning.

Answer in English, concisely and concretely. If the user gives new information, update your verdict.`

interface VersionRow {
	id: number
	version: number
	content: string
	is_active: number
	created_at: string
}

export interface PromptVersion {
	id: number
	version: number
	content: string
	isActive: boolean
	createdAt: string
}

function toVersion(row: VersionRow): PromptVersion {
	return {
		id: row.id,
		version: row.version,
		content: row.content,
		isActive: row.is_active === 1,
		createdAt: toIso(row.created_at),
	}
}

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
			.all<VersionRow>('SELECT * FROM prompt_versions ORDER BY version DESC')
			.map(toVersion)
	}

	get(id: number): PromptVersion {
		const row = this.db.get<VersionRow>(
			'SELECT * FROM prompt_versions WHERE id = ?',
			id,
		)
		if (!row) throw new NotFoundException(`Prompt version ${id} not found`)
		return toVersion(row)
	}

	getActive(): PromptVersion {
		const row = this.db.get<VersionRow>(
			'SELECT * FROM prompt_versions WHERE is_active = 1',
		)
		if (!row) throw new NotFoundException('No active prompt version')
		return toVersion(row)
	}

	/** Każdy zapis to nowa, niezmienna wersja - od razu aktywna. */
	create(content: string): PromptVersion {
		const trimmed = content?.trim()
		if (!trimmed) throw new BadRequestException('Prompt cannot be empty')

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

	activate(id: number): PromptVersion {
		this.get(id)
		this.db.transaction(() => {
			this.db.run('UPDATE prompt_versions SET is_active = 0')
			this.db.run('UPDATE prompt_versions SET is_active = 1 WHERE id = ?', id)
		})
		return this.get(id)
	}
}
