import { randomUUID } from 'node:crypto'
import { ConflictException, NotFoundException } from '@nestjs/common'
import { AgentService } from '../agent/agent.service.js'
import { ClaudeRunOptions, ClaudeService } from '../claude/claude.service.js'
import { DbService } from '../db/db.service.js'
import { MatchesService } from '../matches/matches.service.js'
import { ChatService, ChatStreamEvent } from './chat.service.js'

const REPLY = 'Typ: gospodarze.'
const BLOCK =
	'<match_result>{"home":"A","away":"B","pick":"1","confidence":70}</match_result>'

function setup(
	run?: (
		options: ClaudeRunOptions,
	) => AsyncGenerator<{ type: 'delta'; text: string }>,
) {
	process.env.DB_PATH = ':memory:'
	const db = new DbService()
	const agent = new AgentService(db)
	agent.onModuleInit()
	const calls: ClaudeRunOptions[] = []
	const claude = {
		run:
			run ??
			async function* (options: ClaudeRunOptions) {
				calls.push(options)
				yield { type: 'delta' as const, text: `${REPLY}\n\n${BLOCK}` }
			},
	} as unknown as ClaudeService
	const chat = new ChatService(db, agent, claude, new MatchesService(db))
	const send = async (id: string, text: string) => {
		const events = []
		for await (const e of chat.start(id, text).subscribe()) events.push(e)
		return events
	}
	return { db, agent, chat, calls, send }
}

describe('ChatService', () => {
	it('a new chat uses Opus 5.5 and the active prompt version by default', () => {
		const { chat, agent } = setup()
		expect(chat.create()).toMatchObject({
			locked: false,
			promptVersion: { id: agent.getActive().id, model: 'claude-opus-5-5' },
		})
	})

	it('before the first message the model and prompt version can be changed', () => {
		const { chat, agent } = setup()
		const v2 = agent.create('Drugi prompt')
		const { id } = chat.create({ promptVersionId: 1 })

		const updated = chat.update(id, {
			promptVersionId: v2.id,
			model: 'claude-sonnet-5-5',
		})
		expect(updated.promptVersion).toMatchObject({
			id: v2.id,
			version: 2,
			model: 'claude-sonnet-5-5',
		})
	})

	it('rejects an unknown model', () => {
		const { chat } = setup()
		expect(() => chat.create({ model: 'gpt-4' })).toThrow(/Model must be/)
		expect(() => chat.update(chat.create().id, { model: 'sonnet' })).toThrow(
			/Model must be/,
		)
	})

	it('after the first message the agent is locked, and Claude gets the model from the session', async () => {
		const { chat, calls, send } = setup()
		const { id } = chat.create({ model: 'claude-haiku-5-5' })

		const events = await send(id, 'Arsenal - Chelsea')
		expect(events.at(-1)).toMatchObject({
			type: 'done',
			chat: { locked: true },
		})
		expect(calls[0]).toMatchObject({ model: 'claude-haiku-5-5', resume: false })
		expect(calls[0].systemPrompt).toContain('match_result')

		expect(() => chat.update(id, { model: 'claude-opus-5-5' })).toThrow(
			ConflictException,
		)

		await send(id, 'a jeśli kontuzje?')
		expect(calls[1]).toMatchObject({ resume: true, model: 'claude-haiku-5-5' })
	})

	it('a failed first message releases the lock and changes the Claude session id', async () => {
		const { chat, db, send } = setup(async function* () {
			throw new Error('claude padł')
			// biome-ignore lint/correctness/noUnreachable: yield makes this a generator, and the test must throw before the first event
			yield { type: 'delta' as const, text: '' }
		})
		const { id } = chat.create()
		const before = db.get<{ claude_session_id: string }>(
			'SELECT claude_session_id FROM chat_sessions WHERE id = ?',
			id,
		)

		const events = await send(id, 'cześć')
		expect(events).toEqual([{ type: 'error', message: 'claude padł' }])
		expect(chat.get(id)).toMatchObject({ locked: false, messages: [] })
		expect(chat.update(id, { model: 'claude-sonnet-5-5' }).locked).toBe(false)

		const after = db.get<{ claude_session_id: string }>(
			'SELECT claude_session_id FROM chat_sessions WHERE id = ?',
			id,
		)
		expect(after?.claude_session_id).not.toBe(before?.claude_session_id)
	})

	describe('deleting a chat', () => {
		const count = (db: ReturnType<typeof setup>['db'], table: string) =>
			db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n

		it('deletes the messages, the prediction and a match left without predictions', async () => {
			const { chat, db, send } = setup()
			const { id } = chat.create()
			await send(id, 'A - B')
			expect(count(db, 'predictions')).toBe(1)

			chat.remove(id)

			expect(chat.list()).toEqual([])
			expect(count(db, 'messages')).toBe(0)
			expect(count(db, 'predictions')).toBe(0)
			expect(count(db, 'matches')).toBe(0)
			expect(() => chat.get(id)).toThrow(NotFoundException)
		})

		it('keeps the match (and its result) while another chat has a prediction for it', async () => {
			const { chat, db, send } = setup()
			const first = chat.create()
			const second = chat.create()
			await send(first.id, 'A - B')
			await send(second.id, 'A - B')
			db.run("UPDATE matches SET actual_outcome = '1'")

			chat.remove(first.id)
			expect(count(db, 'matches')).toBe(1)
			expect(count(db, 'predictions')).toBe(1)
			expect(db.get('SELECT actual_outcome FROM matches')).toMatchObject({
				actual_outcome: '1',
			})

			chat.remove(second.id)
			expect(count(db, 'matches')).toBe(0)
		})

		it('also deletes an empty chat without a match', () => {
			const { chat, db } = setup()
			const { id } = chat.create()
			chat.remove(id)
			expect(count(db, 'chat_sessions')).toBe(0)
		})

		it('chat ids are UUIDs and the list is newest first', () => {
			const { chat } = setup()
			const first = chat.create()
			const second = chat.create()
			expect(first.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/)
			expect(first.id).not.toBe(second.id)
			expect(chat.list().map((c) => c.id)).toEqual([second.id, first.id])
		})

		it('numbers do not grow after deletion: a new chat does not get a "big" id', () => {
			const { chat } = setup()
			for (let i = 0; i < 5; i++) chat.remove(chat.create().id)
			expect(chat.create().id).toMatch(/^[0-9a-f-]{36}$/)
		})

		it('returns 404 for an unknown chat', () => {
			const { chat } = setup()
			expect(() => chat.remove(randomUUID())).toThrow(NotFoundException)
		})

		it('does not delete a chat in which the agent is answering right now', async () => {
			let release = () => {}
			const gate = new Promise<void>((resolve) => {
				release = resolve
			})
			const { chat, send } = setup(async function* () {
				await gate
				yield { type: 'delta' as const, text: REPLY }
			})
			const { id } = chat.create()

			const pending = send(id, 'cześć')
			expect(() => chat.remove(id)).toThrow(ConflictException)

			release()
			await pending
			expect(() => chat.remove(id)).not.toThrow()
		})
	})

	describe('background answer (page refresh)', () => {
		const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

		/** An agent that answers in two chunks; the second waits for `release()`. */
		function slowAgent() {
			let release = () => {}
			const gate = new Promise<void>((resolve) => {
				release = resolve
			})
			const run = async function* () {
				yield { type: 'delta' as const, text: 'Hello ' }
				await gate
				yield { type: 'delta' as const, text: `world.\n\n${BLOCK}` }
			}
			return { run, release }
		}

		it('the agent finishes and saves the answer when nobody is listening', async () => {
			const { run, release } = slowAgent()
			const { chat, db } = setup(run)
			const { id } = chat.create()

			chat.start(id, 'A - B') // without a subscription: as after closing the tab
			await tick()
			expect(chat.get(id).running).toBe(true)

			release()
			await vi.waitFor(() => expect(chat.get(id).running).toBe(false))
			expect(chat.get(id).messages.map((m) => m.role)).toEqual([
				'user',
				'assistant',
			])
			expect(chat.get(id).messages[1].content).toBe('Hello world.')
			expect(
				db.get<{ n: number }>('SELECT COUNT(*) AS n FROM predictions')?.n,
			).toBe(1)
		})

		it('after a refresh you can attach: first the text so far, then the rest', async () => {
			const { run, release } = slowAgent()
			const { chat } = setup(run)
			const { id } = chat.create()
			chat.start(id, 'A - B')
			await tick()

			const attached = chat.activeRun(id)
			if (!attached) throw new Error('expected an active run')
			const events: ChatStreamEvent[] = []
			const reader = (async () => {
				for await (const e of attached.subscribe()) events.push(e)
			})()
			await tick()
			expect(events).toEqual([{ type: 'delta', text: 'Hello ' }])

			release()
			await reader
			expect(events.map((e) => e.type)).toEqual(['delta', 'delta', 'done'])
			expect(events.at(-1)).toMatchObject({
				type: 'done',
				chat: { running: false },
			})
		})

		it('detaching a listener does not interrupt the agent', async () => {
			const { run, release } = slowAgent()
			const { chat } = setup(run)
			const { id } = chat.create()
			const started = chat.start(id, 'A - B')
			await tick()

			const closed = new AbortController()
			const seen: ChatStreamEvent[] = []
			const reader = (async () => {
				for await (const e of started.subscribe(closed.signal)) seen.push(e)
			})()
			await tick()
			closed.abort() // like a closed connection
			await reader
			expect(seen).toEqual([{ type: 'delta', text: 'Hello ' }])

			expect(chat.activeRun(id)).toBe(started)
			release()
			await vi.waitFor(() => expect(chat.get(id).running).toBe(false))
		})

		it('activeRun returns undefined when the agent is idle', async () => {
			const { chat, send } = setup()
			const { id } = chat.create()
			expect(chat.activeRun(id)).toBeUndefined()
			await send(id, 'A - B')
			expect(chat.activeRun(id)).toBeUndefined()
		})
	})
})
