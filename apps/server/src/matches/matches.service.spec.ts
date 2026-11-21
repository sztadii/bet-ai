import { randomUUID } from 'node:crypto'
import { AgentService } from '../agent/agent.service.js'
import { DbService } from '../db/db.service.js'
import { MatchesService } from './matches.service.js'

function setup() {
	process.env.DB_PATH = ':memory:'
	const db = new DbService()
	const agent = new AgentService(db)
	agent.onModuleInit()
	const matches = new MatchesService(db)
	const session = () => {
		const id = randomUUID()
		db.run(
			'INSERT INTO chat_sessions (id, claude_session_id, prompt_version_id) VALUES (?, ?, ?)',
			id,
			'x',
			agent.getActive().id,
		)
		return id
	}
	return { db, agent, matches, session }
}

const result = (over = {}) => ({
	home: 'Arsenal',
	away: 'Chelsea',
	competition: null,
	kickoffDate: '2026-11-22',
	pick: '1' as const,
	score: '2:1',
	confidence: 60,
	summary: 's',
	...over,
})

describe('MatchesService', () => {
	it('changing its mind within one session overwrites the prediction (a single record)', () => {
		const { matches, agent, session } = setup()
		const s = session()
		matches.recordResult(s, agent.getActive().id, result())
		matches.recordResult(
			s,
			agent.getActive().id,
			result({ pick: 'X', confidence: 40 }),
		)

		const list = matches.list()
		expect(list).toHaveLength(1)
		expect(list[0].predictions).toHaveLength(1)
		expect(list[0].predictions[0]).toMatchObject({ pick: 'X', confidence: 40 })
	})

	it('the same match with different prompt versions gives one match and many predictions', () => {
		const { matches, agent, session } = setup()
		const v1 = agent.getActive().id
		matches.recordResult(session(), v1, result())
		const v2 = agent.create('Nowy prompt').id
		matches.recordResult(session(), v2, result({ pick: '2' }))

		const [match] = matches.list()
		expect(matches.list()).toHaveLength(1)
		expect(match.predictions.map((p) => p.promptVersion.version)).toEqual([
			2, 1,
		])
	})

	it('specifying the match (a date was added) leaves no orphaned record', () => {
		const { matches, agent, session } = setup()
		const s = session()
		matches.recordResult(s, agent.getActive().id, result({ kickoffDate: null }))
		matches.recordResult(s, agent.getActive().id, result())
		expect(matches.list()).toHaveLength(1)
	})

	it('computes accuracy per prompt version', () => {
		const { matches, agent, session } = setup()
		const v1 = agent.getActive().id
		matches.recordResult(session(), v1, result())
		matches.recordResult(
			session(),
			v1,
			result({ home: 'Real', away: 'Barca', pick: '2' }),
		)
		const [a, b] = matches.list()
		matches.setActualOutcome(a.id, '1')
		matches.setActualOutcome(b.id, '1')

		expect(matches.stats()).toEqual([
			expect.objectContaining({ version: 1, total: 2, correct: 1 }),
		])
	})
})

describe('AgentService', () => {
	it('every save creates a new active version', () => {
		const { agent } = setup()
		const v2 = agent.create('Prompt 2')
		expect(v2).toMatchObject({ version: 2, isActive: true })
		expect(agent.list().filter((v) => v.isActive)).toHaveLength(1)
		expect(agent.activate(agent.list()[1].id)).toMatchObject({
			version: 1,
			isActive: true,
		})
		expect(agent.getActive().version).toBe(1)
	})
})
