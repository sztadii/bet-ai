import { DatePipe } from '@angular/common'
import { httpResource } from '@angular/common/http'
import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { RouterLink } from '@angular/router'
import { HlmCardImports } from '@spartan-ng/helm/card'
import { ApiService } from '../../api.service'
import type { Match, Pick, Prediction, VersionStats } from '../../models'

@Component({
	selector: 'app-matches-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, RouterLink, HlmCardImports],
	templateUrl: './matches.page.html',
})
export class MatchesPage {
	protected readonly api = inject(ApiService)

	protected readonly matches = httpResource<Match[]>(() => '/api/matches')
	protected readonly stats = httpResource<VersionStats[]>(
		() => '/api/matches/stats',
	)
	protected readonly outcomes: Pick[] = ['1', 'X', '2']

	protected percent(s: VersionStats): number {
		return Math.round((s.correct / s.total) * 100)
	}

	/** Typ jest szary, dopóki nie ma faktycznego wyniku; potem zielony (trafiony) lub czerwony. */
	protected pickClass(match: Match, p: Prediction): string {
		const base =
			'inline-grid size-7 place-items-center rounded-md text-sm font-semibold'
		if (!match.actualOutcome) return `${base} bg-muted text-foreground`
		return p.pick === match.actualOutcome
			? `${base} bg-success/15 text-success`
			: `${base} bg-destructive/10 text-destructive`
	}

	protected pickTitle(match: Match, p: Prediction): string | null {
		if (!match.actualOutcome) return null
		return p.pick === match.actualOutcome ? 'Correct' : 'Wrong'
	}

	protected async setOutcome(match: Match, outcome: Pick) {
		await this.api.setActualOutcome(
			match.id,
			match.actualOutcome === outcome ? null : outcome,
		)
		this.matches.reload()
		this.stats.reload()
	}
}
