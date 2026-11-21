import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Res,
} from '@nestjs/common'
import type { Response } from 'express'
import { ChatService } from './chat.service.js'

@Controller('chats')
export class ChatController {
	constructor(private readonly chat: ChatService) {}

	@Get()
	list() {
		return this.chat.list()
	}

	@Post()
	create(@Body() body: { promptVersionId?: number; model?: string }) {
		return this.chat.create(body ?? {})
	}

	@Patch(':id')
	update(
		@Param('id', ParseIntPipe) id: number,
		@Body() body: { promptVersionId?: number; model?: string },
	) {
		return this.chat.update(id, body ?? {})
	}

	@Get(':id')
	get(@Param('id', ParseIntPipe) id: number) {
		return this.chat.get(id)
	}

	@Delete(':id')
	@HttpCode(204)
	remove(@Param('id', ParseIntPipe) id: number) {
		this.chat.remove(id)
	}

	/** Odpowiedź jako strumień NDJSON: {type:'delta'|'done'|'error', ...} w osobnych liniach. */
	@Post(':id/messages')
	async send(
		@Param('id', ParseIntPipe) id: number,
		@Body() body: { content: string },
		@Res() res: Response,
	) {
		const abort = new AbortController()
		res.on('close', () => {
			if (!res.writableEnded) abort.abort()
		})

		const stream = this.chat.send(id, body?.content, abort.signal)
		// pierwszy element pobieramy przed nagłówkami, żeby błędy walidacji zwróciły normalny kod HTTP
		const first = await stream.next()

		res
			.status(200)
			.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
		res.setHeader('Cache-Control', 'no-cache')
		res.flushHeaders()

		if (!first.done) {
			res.write(`${JSON.stringify(first.value)}\n`)
			for await (const event of stream) res.write(`${JSON.stringify(event)}\n`)
		}
		res.end()
	}
}
