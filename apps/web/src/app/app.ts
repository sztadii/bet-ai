import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="flex h-screen flex-col bg-background text-foreground">
      <header class="flex h-14 shrink-0 items-center gap-6 border-b px-6">
        <span class="text-lg font-semibold tracking-tight">Bet AI</span>
        <nav class="flex gap-1">
          @for (link of links; track link.path) {
            <a
              [routerLink]="link.path"
              routerLinkActive="bg-accent text-accent-foreground"
              class="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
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
  ];
}
