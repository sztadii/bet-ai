import { Body, Controller, Get, ParseIntPipe, Param, Post } from '@nestjs/common';
import { RESULT_FOOTER } from '../claude/match-result.js';
import { DEFAULT_MODEL, MODELS } from '../claude/models.js';
import { AgentService } from './agent.service.js';

@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentService) {}

  @Get()
  info() {
    return { models: MODELS, defaultModel: DEFAULT_MODEL, footer: RESULT_FOOTER.trim() };
  }

  @Get('versions')
  list() {
    return this.agent.list();
  }

  @Post('versions')
  create(@Body() body: { content: string }) {
    return this.agent.create(body?.content);
  }

  @Post('versions/:id/activate')
  activate(@Param('id', ParseIntPipe) id: number) {
    return this.agent.activate(id);
  }
}
