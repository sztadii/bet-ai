import {
	BadRequestException,
	ConflictException,
	NotFoundException,
} from '@nestjs/common'
import { DbService } from '../db/db.service.js'
import { AgentService } from './agent.service.js'

function setup() {
	process.env.DB_PATH = ':memory:'
	const db = new DbService()
	const agent = new AgentService(db)
	agent.onModuleInit()
	return { agent, db }
}

describe('AgentService', () => {
	it('tworzy domyślną wersję 1 jako aktywną', () => {
		const { agent } = setup()
		expect(agent.list()).toMatchObject([{ version: 1, isActive: true }])
	})

	it('nowa wersja dostaje kolejny numer i staje się aktywna', () => {
		const { agent } = setup()
		const v2 = agent.create('  Prompt dwa  ')
		expect(v2).toMatchObject({
			version: 2,
			content: 'Prompt dwa',
			isActive: true,
		})
		expect(
			agent
				.list()
				.filter((v) => v.isActive)
				.map((v) => v.version),
		).toEqual([2])
	})

	it('update zmienia treść w miejscu i nie rusza numeru ani aktywności', () => {
		const { agent } = setup()
		const v1 = agent.getActive()
		const v2 = agent.create('Prompt dwa')

		const updated = agent.update(v1.id, 'Poprawiony prompt jeden')

		expect(updated).toMatchObject({
			id: v1.id,
			version: 1,
			content: 'Poprawiony prompt jeden',
			isActive: false,
		})
		expect(agent.get(v2.id)).toMatchObject({
			content: 'Prompt dwa',
			isActive: true,
		})
		expect(agent.list()).toHaveLength(2)
	})

	it('odrzuca pustą treść i nieistniejącą wersję', () => {
		const { agent } = setup()
		const v1 = agent.getActive()
		expect(() => agent.update(v1.id, '   ')).toThrow(BadRequestException)
		expect(() => agent.create('')).toThrow(BadRequestException)
		expect(() => agent.update(999, 'x')).toThrow(NotFoundException)
		expect(agent.get(v1.id).content).not.toBe('')
	})

	it('usuwa nieaktywną wersję bez rozmów, a jej numer trafia do kolejnej', () => {
		const { agent } = setup()
		const v1 = agent.getActive()
		agent.create('Prompt dwa')
		const v3 = agent.create('Prompt trzy')
		agent.activate(v1.id)

		agent.remove(v3.id)

		expect(agent.list().map((v) => v.version)).toEqual([2, 1])
		expect(agent.getActive().version).toBe(1)
		expect(agent.create('Znowu trzy').version).toBe(3)
	})

	it('nie usuwa aktywnej wersji', () => {
		const { agent } = setup()
		const v1 = agent.getActive()
		expect(() => agent.remove(v1.id)).toThrow(/active version/)

		const v2 = agent.create('Prompt dwa')
		expect(() => agent.remove(v2.id)).toThrow(ConflictException)
		expect(agent.list()).toHaveLength(2)
	})

	it('nie usuwa wersji używanej przez rozmowę', () => {
		const { agent, db } = setup()
		const v1 = agent.getActive()
		agent.create('Prompt dwa') // v1 przestaje być aktywna
		db.run(
			'INSERT INTO chat_sessions (id, claude_session_id, prompt_version_id) VALUES (?, ?, ?)',
			'11111111-1111-4111-8111-111111111111',
			'claude-session',
			v1.id,
		)
		expect(agent.get(v1.id).chatCount).toBe(1)
		expect(() => agent.remove(v1.id)).toThrow(/used by 1 chat/)
		expect(() => agent.remove(999)).toThrow(NotFoundException)
		expect(agent.list()).toHaveLength(2)
	})
})
