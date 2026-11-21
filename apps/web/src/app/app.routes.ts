import type { Routes } from '@angular/router'

export const routes: Routes = [
	{ path: '', pathMatch: 'full', redirectTo: 'chat' },
	{
		path: 'chat',
		loadComponent: () =>
			import('./pages/chat/chat.page').then((m) => m.ChatPage),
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
