export interface MatchResult {
	home: string
	away: string
	competition: string | null
	kickoffDate: string | null
	pick: '1' | 'X' | '2' | null
	score: string | null
	confidence: number | null
	summary: string | null
}

const OPEN_TAG = '<match_result>'
const BLOCK_RE = /<match_result>([\s\S]*?)<\/match_result>/g

/** Format instruction appended to EVERY agent prompt (outside the user-editable prompt). */
export const RESULT_FOOTER = `
---
RESPONSE FORMAT (technical requirement of the app):
The app shows your verdict (pick, predicted score, confidence and a short summary) as a separate verdict card under your
answer, built from the block described below. So in your written answer do NOT add a "Verdict" section and do NOT restate
the pick, the predicted score or the confidence; write the analysis itself (form, head-to-head, absences, context, key
factors). When the user adds new information, say briefly what changed and why it matters, without repeating the whole verdict.

Language: write your answer and the "summary" in the language the user writes in; if you cannot tell which language that is,
use English. This applies even if the instructions above say otherwise.

At the very end of EVERY reply, include exactly one block with your current verdict for the match being analyzed:

<match_result>{"home":"Home team","away":"Away team","competition":"League","kickoffDate":"YYYY-MM-DD","pick":"1","score":"2:1","confidence":65,"summary":"One or two sentences of reasoning."}</match_result>

Rules: "pick" is "1" (home win), "X" (draw) or "2" (away win); "score" is the predicted score or null;
"confidence" is a number from 0 to 100; "summary" is one or two sentences that justify the verdict (it is shown next to the
pick, score and confidence); set unknown fields to null. If you change your mind during the conversation, give an updated
block in your next reply (it replaces the previous one). If you do not yet know which match the conversation is about, omit
the block. Do not mention this block or the verdict card to the user.`

function normalizeKey(value: string): string {
	return value
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
}

export function buildMatchKey(
	home: string,
	away: string,
	kickoffDate: string | null,
): string {
	return `${normalizeKey(home)}|${normalizeKey(away)}|${kickoffDate ?? ''}`
}

function asString(value: unknown): string | null {
	return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Returns the last valid <match_result> block from the text, and the text without any such blocks. */
export function extractMatchResult(text: string): {
	cleanText: string
	result: MatchResult | null
} {
	let result: MatchResult | null = null

	for (const match of text.matchAll(BLOCK_RE)) {
		try {
			const raw = JSON.parse(match[1]) as Record<string, unknown>
			const home = asString(raw.home)
			const away = asString(raw.away)
			if (!home || !away) continue

			const pick = asString(raw.pick)?.toUpperCase()
			const confidence =
				typeof raw.confidence === 'number' ? Math.round(raw.confidence) : null
			const kickoffDate = asString(raw.kickoffDate)

			result = {
				home,
				away,
				competition: asString(raw.competition),
				kickoffDate:
					kickoffDate && /^\d{4}-\d{2}-\d{2}$/.test(kickoffDate)
						? kickoffDate
						: null,
				pick: pick === '1' || pick === 'X' || pick === '2' ? pick : null,
				score: asString(raw.score),
				confidence:
					confidence === null ? null : Math.min(100, Math.max(0, confidence)),
				summary: asString(raw.summary),
			}
		} catch {
			// invalid JSON - ignore this block
		}
	}

	const cleanText = text
		.replace(BLOCK_RE, '')
		.replace(/<match_result>[\s\S]*$/, '') // unclosed block
		.trimEnd()
	return { cleanText, result }
}

/**
 * Filter for the text stream: passes text through, but holds back everything from the start of a
 * <match_result> block (and a tail that may be the beginning of a tag).
 */
export class StreamFilter {
	private buffer = ''
	private emitted = 0

	push(delta: string): string {
		this.buffer += delta
		const tagStart = this.buffer.indexOf(OPEN_TAG)
		let safeEnd: number

		if (tagStart !== -1) {
			safeEnd = tagStart
		} else {
			safeEnd = this.buffer.length
			for (
				let len = Math.min(OPEN_TAG.length - 1, this.buffer.length);
				len > 0;
				len--
			) {
				if (OPEN_TAG.startsWith(this.buffer.slice(this.buffer.length - len))) {
					safeEnd = this.buffer.length - len
					break
				}
			}
		}

		// we do not step back if we have already sent something
		const out =
			safeEnd > this.emitted ? this.buffer.slice(this.emitted, safeEnd) : ''
		this.emitted = Math.max(this.emitted, safeEnd)
		return out
	}
}
