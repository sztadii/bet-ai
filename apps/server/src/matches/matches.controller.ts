import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { MatchesService } from './matches.service.js';

@Controller('matches')
export class MatchesController {
  constructor(private readonly matches: MatchesService) {}

  @Get()
  list() {
    return this.matches.list();
  }

  @Get('stats')
  stats() {
    return this.matches.stats();
  }

  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: { actualOutcome: string | null }) {
    return this.matches.setActualOutcome(id, body?.actualOutcome ?? null);
  }
}
