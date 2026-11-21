import { Component } from '@angular/core'
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router'

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, RouterLink, RouterLinkActive],
	templateUrl: './app.html',
})
export class App {
	protected readonly links = [
		{ path: '/chat', label: 'Chat', icon: 'chat' },
		{ path: '/matches', label: 'Matches', icon: 'trophy' },
		{ path: '/agent', label: 'Agent', icon: 'sparkles' },
	]
}
