import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module.js';
import { ClaudeModule } from '../claude/claude.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [AgentModule, ClaudeModule, MatchesModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
