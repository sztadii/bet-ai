import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseIntPipe,
	Post,
	Put,
} from '@nestjs/common'
import { RESULT_FOOTER } from '../claude/match-result.js'
import { DEFAULT_MODEL, MODELS } from '../claude/models.js'
import { AgentService } from './agent.service.js'

@Controller('agent')
export class AgentController {
	constructor(private readonly agent: AgentService) {}

	@Get()
	info() {
		return {
			models: MODELS,
			defaultModel: DEFAULT_MODEL,
			footer: RESULT_FOOTER.trim(),
		}
	}

	@Get('versions')
	list() {
		return this.agent.list()
	}

	@Post('versions')
	create(@Body() body: { content: string }) {
		return this.agent.create(body?.content)
	}

	@Put('versions/:id')
	update(
		@Param('id', ParseIntPipe) id: number,
		@Body() body: { content: string },
	) {
		return this.agent.update(id, body?.content)
	}

	@Delete('versions/:id')
	@HttpCode(204)
	remove(@Param('id', ParseIntPipe) id: number) {
		this.agent.remove(id)
	}

	@Post('versions/:id/activate')
	activate(@Param('id', ParseIntPipe) id: number) {
		return this.agent.activate(id)
	}
}
