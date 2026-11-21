import { Module } from '@nestjs/common';
import { AgentModule } from './agent/agent.module.js';
import { ChatModule } from './chat/chat.module.js';
import { DbModule } from './db/db.module.js';
import { MatchesModule } from './matches/matches.module.js';

@Module({ imports: [DbModule, AgentModule, MatchesModule, ChatModule] })
export class AppModule {}
