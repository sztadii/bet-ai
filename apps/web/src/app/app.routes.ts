import type { Routes } from '@angular/router'
import { firstChatGuard } from './first-chat.guard'

export const routes: Routes = [
	{ path: '', pathMatch: 'full', redirectTo: 'chat' },
	// always redirects (see the guard), so there is no component here
	{
		path: 'chat',
		pathMatch: 'full',
		canActivate: [firstChatGuard],
		children: [],
	},
	{
		path: 'chat/:id',
		loadComponent: () =>
			import('./pages/chat/chat.page').then((m) => m.ChatPage),
	},
	{
		path: 'matches',
		loadComponent: () =>
			import('./pages/matches/matches.page').then((m) => m.MatchesPage),
	},
	{
		path: 'agent',
		loadComponent: () =>
			import('./pages/agent/agent.page').then((m) => m.AgentPage),
	},
	{ path: '**', redirectTo: 'chat' },
]
