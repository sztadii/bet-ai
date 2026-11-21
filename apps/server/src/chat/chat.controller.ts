import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Res,
} from '@nestjs/common'
import type { Response } from 'express'
import { ChatService } from './chat.service.js'
import { ChatRun } from './chat-run.js'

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
		@Param('id', ParseUUIDPipe) id: string,
		@Body() body: { promptVersionId?: number; model?: string },
	) {
		return this.chat.update(id, body ?? {})
	}

	@Get(':id')
	get(@Param('id', ParseUUIDPipe) id: string) {
		return this.chat.get(id)
	}

	@Delete(':id')
	@HttpCode(204)
	remove(@Param('id', ParseUUIDPipe) id: string) {
		this.chat.remove(id)
	}

	/** The answer as an NDJSON stream: {type:'delta'|'done'|'error', ...} on separate lines. */
	@Post(':id/messages')
	async send(
		@Param('id', ParseUUIDPipe) id: string,
		@Body() body: { content: string },
		@Res() res: Response,
	) {
		// validation errors are thrown here, before the stream headers, so they come back as a normal HTTP status
		await this.stream(this.chat.start(id, body?.content), res)
	}

	/** Attaches to the agent's answer in progress (e.g. after a page refresh); 204 when the agent is idle. */
	@Get(':id/stream')
	async attach(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
		const run = this.chat.activeRun(id)
		if (!run) {
			res.status(204).end()
			return
		}
		await this.stream(run, res)
	}

	private async stream(run: ChatRun, res: Response) {
		// closing the connection only detaches the listener - the agent keeps working and saves the answer
		const closed = new AbortController()
		res.on('close', () => closed.abort())

		res
			.status(200)
			.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
		res.setHeader('Cache-Control', 'no-cache')
		res.flushHeaders()

		for await (const event of run.subscribe(closed.signal))
			res.write(`${JSON.stringify(event)}\n`)
		res.end()
	}
}
