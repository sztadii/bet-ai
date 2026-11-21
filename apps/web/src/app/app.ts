import { Component } from '@angular/core'
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router'

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, RouterLink, RouterLinkActive],
	template: `
		<div class="flex h-screen flex-col bg-background text-foreground">
			<header class="flex h-14 shrink-0 items-center gap-8 border-b bg-card px-6">
				<a routerLink="/" class="flex items-center gap-2.5">
					<span class="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
						<svg
							viewBox="0 0 24 24"
							class="size-4"
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M3 17l6-6 4 4 8-8" />
							<path d="M14 7h7v7" />
						</svg>
					</span>
					<span class="text-[15px] font-semibold tracking-tight">Bet AI</span>
				</a>
				<nav class="flex h-full items-stretch gap-1">
					@for (link of links; track link.path) {
						<a
							[routerLink]="link.path"
							routerLinkActive="text-foreground! after:opacity-100!"
							class="relative flex items-center px-3 text-sm font-medium text-muted-foreground transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary after:opacity-0 after:transition-opacity hover:text-foreground"
						>
							{{ link.label }}
						</a>
					}
				</nav>
			</header>
			<main class="min-h-0 flex-1"><router-outlet /></main>
		</div>
	`,
})
export class App {
	protected readonly links = [
		{ path: '/chat', label: 'Chat' },
		{ path: '/matches', label: 'Matches' },
		{ path: '/agent', label: 'Agent' },
	]
}
