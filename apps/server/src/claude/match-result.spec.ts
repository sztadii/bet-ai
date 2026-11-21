import {
	buildMatchKey,
	extractMatchResult,
	StreamFilter,
} from './match-result.js'

const block = (json: object) =>
	`<match_result>${JSON.stringify(json)}</match_result>`

describe('extractMatchResult', () => {
	it('extracts the result and cleans the text', () => {
		const text = `Typuję gospodarzy.\n\n${block({ home: 'Arsenal', away: 'Chelsea', kickoffDate: '2026-11-22', pick: '1', score: '2:1', confidence: 65, summary: 'Forma.' })}`
		const { cleanText, result } = extractMatchResult(text)
		expect(cleanText).toBe('Typuję gospodarzy.')
		expect(result).toMatchObject({
			home: 'Arsenal',
			away: 'Chelsea',
			pick: '1',
			confidence: 65,
			kickoffDate: '2026-11-22',
		})
	})

	it('takes the last block when the agent changed its mind', () => {
		const text = `${block({ home: 'A', away: 'B', pick: '1' })} ... ${block({ home: 'A', away: 'B', pick: 'X' })}`
		expect(extractMatchResult(text).result?.pick).toBe('X')
	})

	it('ignores invalid JSON and missing teams, and normalizes the fields', () => {
		expect(
			extractMatchResult('<match_result>{nie json}</match_result>').result,
		).toBeNull()
		expect(extractMatchResult(block({ home: 'A' })).result).toBeNull()
		const { result } = extractMatchResult(
			block({
				home: 'A',
				away: 'B',
				pick: 'z',
				confidence: 250,
				kickoffDate: 'jutro',
			}),
		)
		expect(result).toMatchObject({
			pick: null,
			confidence: 100,
			kickoffDate: null,
		})
	})

	it('removes an unclosed block', () => {
		expect(extractMatchResult('Tekst <match_result>{"home":').cleanText).toBe(
			'Tekst',
		)
	})
})

describe('StreamFilter', () => {
	const run = (chunks: string[]) => {
		const filter = new StreamFilter()
		return chunks.map((c) => filter.push(c)).join('')
	}

	it('passes plain text through', () => {
		expect(run(['Cześć', ' świecie <3'])).toBe('Cześć świecie <3')
	})

	it('cuts the block off even when the tag arrives in chunks', () => {
		expect(
			run(['Wynik 2:1.\n\n<match', '_result>{"home":"A"}', '</match_result>']),
		).toBe('Wynik 2:1.\n\n')
		expect(run(['abc <', 'match_res', 'ult>{}</match_result>'])).toBe('abc ')
	})

	it('releases the held-back fragment when it was not a tag', () => {
		expect(run(['a <mat', 'ch point'])).toBe('a <match point')
	})
})

describe('buildMatchKey', () => {
	it('ignores case, diacritics and special characters', () => {
		expect(
			buildMatchKey('Atlético Madrid', 'FC  Barcelona', '2026-01-01'),
		).toBe(buildMatchKey('atletico madrid', 'fc barcelona', '2026-01-01'))
	})
})
