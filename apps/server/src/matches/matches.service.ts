import {
	BadRequestException,
	Injectable,
	NotFoundException,
} from '@nestjs/common'
import { buildMatchKey, MatchResult } from '../claude/match-result.js'
import { DbService, toIso } from '../db/db.service.js'

export interface PredictionDto {
	id: number
	sessionId: string
	matchId: number
	promptVersion: { id: number; version: number; model: string }
	pick: string | null
	score: string | null
	confidence: number | null
	summary: string | null
	updatedAt: string
}

export interface MatchDto {
	id: number
	home: string
	away: string
	competition: string | null
	kickoffDate: string | null
	actualOutcome: string | null
	predictions: PredictionDto[]
}

export interface VersionStats {
	promptVersionId: number
	version: number
	model: string
	total: number
	correct: number
}

interface PredictionRow {
	id: number
	session_id: string
	match_id: number
	prompt_version_id: number
	version: number
	model: string
	pick: string | null
	score: string | null
	confidence: number | null
	summary: string | null
	updated_at: string
}

interface MatchRow {
	id: number
	home: string
	away: string
	competition: string | null
	kickoff_date: string | null
	actual_outcome: string | null
}

const PREDICTION_SELECT = `
  SELECT p.*, v.version, s.model
  FROM predictions p
  JOIN prompt_versions v ON v.id = p.prompt_version_id
  JOIN chat_sessions s ON s.id = p.session_id`

function toPrediction(row: PredictionRow): PredictionDto {
	return {
		id: row.id,
		sessionId: row.session_id,
		matchId: row.match_id,
		promptVersion: {
			id: row.prompt_version_id,
			version: row.version,
			model: row.model,
		},
		pick: row.pick,
		score: row.score,
		confidence: row.confidence,
		summary: row.summary,
		updatedAt: toIso(row.updated_at),
	}
}

@Injectable()
export class MatchesService {
	constructor(private readonly db: DbService) {}

	list(): MatchDto[] {
		const matches = this.db.all<MatchRow>(
			'SELECT * FROM matches ORDER BY COALESCE(kickoff_date, created_at) DESC, id DESC',
		)
		const predictions = this.db
			.all<PredictionRow>(
				`${PREDICTION_SELECT} ORDER BY v.version DESC, p.updated_at DESC`,
			)
			.map(toPrediction)

		return matches.map((m) => ({
			id: m.id,
			home: m.home,
			away: m.away,
			competition: m.competition,
			kickoffDate: m.kickoff_date,
			actualOutcome: m.actual_outcome,
			predictions: predictions.filter((p) => p.matchId === m.id),
		}))
	}

	stats(): VersionStats[] {
		return this.db
			.all<{
				prompt_version_id: number
				version: number
				model: string
				total: number
				correct: number
			}>(
				`SELECT p.prompt_version_id, v.version, s.model,
                COUNT(*) AS total,
                SUM(CASE WHEN p.pick = m.actual_outcome THEN 1 ELSE 0 END) AS correct
         FROM predictions p
         JOIN matches m ON m.id = p.match_id
         JOIN prompt_versions v ON v.id = p.prompt_version_id
         JOIN chat_sessions s ON s.id = p.session_id
         WHERE m.actual_outcome IS NOT NULL
         GROUP BY p.prompt_version_id, s.model
         ORDER BY v.version DESC, s.model`,
			)
			.map((r) => ({
				promptVersionId: r.prompt_version_id,
				version: r.version,
				model: r.model,
				total: r.total,
				correct: r.correct,
			}))
	}

	setActualOutcome(id: number, outcome: string | null) {
		if (outcome !== null && !['1', 'X', '2'].includes(outcome)) {
			throw new BadRequestException(
				'actualOutcome must be "1", "X", "2" or null',
			)
		}
		if (
			this.db.run(
				'UPDATE matches SET actual_outcome = ? WHERE id = ?',
				outcome,
				id,
			).changes === 0
		) {
			throw new NotFoundException(`Match ${id} not found`)
		}
		return this.list().find((m) => m.id === id)
	}

	/** Deletes a match (with its entered result) if no prediction or chat is left on it. */
	removeIfOrphaned(matchId: number) {
		this.db.run(
			`DELETE FROM matches WHERE id = ?
         AND NOT EXISTS (SELECT 1 FROM predictions WHERE match_id = matches.id)
         AND NOT EXISTS (SELECT 1 FROM chat_sessions WHERE match_id = matches.id)`,
			matchId,
		)
	}

	getPrediction(sessionId: string): PredictionDto | null {
		const row = this.db.get<PredictionRow>(
			`${PREDICTION_SELECT} WHERE p.session_id = ?`,
			sessionId,
		)
		return row ? toPrediction(row) : null
	}

	/**
	 * Saves the agent's verdict from a conversation. The match is identified by a key (teams + date),
	 * and there is one prediction per session - later answers overwrite it.
	 */
	recordResult(
		sessionId: string,
		promptVersionId: number,
		result: MatchResult,
	): PredictionDto {
		this.db.transaction(() => {
			const previous = this.db.get<{ match_id: number | null }>(
				'SELECT match_id FROM chat_sessions WHERE id = ?',
				sessionId,
			)

			this.db.run(
				`INSERT INTO matches (match_key, home, away, competition, kickoff_date) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(match_key) DO UPDATE SET
           competition = COALESCE(excluded.competition, competition),
           kickoff_date = COALESCE(excluded.kickoff_date, kickoff_date)`,
				buildMatchKey(result.home, result.away, result.kickoffDate),
				result.home,
				result.away,
				result.competition,
				result.kickoffDate,
			)
			const matchId = this.db.get<{ id: number }>(
				'SELECT id FROM matches WHERE match_key = ?',
				buildMatchKey(result.home, result.away, result.kickoffDate),
			)!.id

			this.db.run(
				'UPDATE chat_sessions SET match_id = ? WHERE id = ?',
				matchId,
				sessionId,
			)
			this.db.run(
				`INSERT INTO predictions (session_id, match_id, prompt_version_id, pick, score, confidence, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           match_id = excluded.match_id, pick = excluded.pick, score = excluded.score,
           confidence = excluded.confidence, summary = excluded.summary, updated_at = datetime('now')`,
				sessionId,
				matchId,
				promptVersionId,
				result.pick,
				result.score,
				result.confidence,
				result.summary,
			)

			// the agent specified the match (e.g. a date was added) - clean up the orphaned record
			if (previous?.match_id && previous.match_id !== matchId) {
				this.db.run(
					`DELETE FROM matches WHERE id = ? AND actual_outcome IS NULL
             AND NOT EXISTS (SELECT 1 FROM predictions WHERE match_id = matches.id)
             AND NOT EXISTS (SELECT 1 FROM chat_sessions WHERE match_id = matches.id)`,
					previous.match_id,
				)
			}
		})

		return this.getPrediction(sessionId)!
	}
}
