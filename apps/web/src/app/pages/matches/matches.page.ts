import { DatePipe } from '@angular/common'
import { httpResource } from '@angular/common/http'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { RouterLink } from '@angular/router'
import { HlmButtonImports } from '@spartan-ng/helm/button'
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip'
import { ApiService } from '../../api.service'
import type { Match, Pick, Prediction, VersionStats } from '../../models'

@Component({
	selector: 'app-matches-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [DatePipe, RouterLink, HlmButtonImports, HlmTooltipImports],
	templateUrl: './matches.page.html',
})
export class MatchesPage {
	protected readonly api = inject(ApiService)

	protected readonly matches = httpResource<Match[]>(() => '/api/matches')
	protected readonly stats = httpResource<VersionStats[]>(
		() => '/api/matches/stats',
	)
	protected readonly outcomes: Pick[] = ['1', 'X', '2']

	/** What the 1/X/2 pick means - for readability instead of a bare digit. */
	protected pickMeaning(pick: Pick | null): string {
		return pick === '1'
			? 'Home win'
			: pick === '2'
				? 'Away win'
				: pick === 'X'
					? 'Draw'
					: ''
	}

	/** E.g. "1 · Real Madrid win" - the hint on the result buttons and the label of a settled match. */
	protected outcomeText(match: Match, outcome: Pick): string {
		if (outcome === 'X') return 'X · Draw'
		return `${outcome} · ${outcome === '1' ? match.home : match.away} win`
	}

	/** Colour of the accuracy indicator: green from 60%, amber from 40%, red below. */
	protected gaugeColor(s: VersionStats): string {
		const value = this.percent(s)
		return value >= 60
			? 'var(--success)'
			: value >= 40
				? 'oklch(0.78 0.16 75)'
				: 'var(--destructive)'
	}

	/** A ring (conic-gradient) filled in proportion to the accuracy. */
	protected gaugeBackground(s: VersionStats): string {
		return `conic-gradient(${this.gaugeColor(s)} ${this.percent(s)}%, var(--muted) 0)`
	}

	/** The best setup (if there are several and one has non-zero accuracy). */
	protected isBest(s: VersionStats): boolean {
		const list = this.stats.value() ?? []
		if (list.length < 2) return false
		const best = Math.max(...list.map((x) => this.percent(x)))
		return best > 0 && this.percent(s) === best
	}

	protected readonly predictionCount = computed(() =>
		(this.matches.value() ?? []).reduce(
			(sum, m) => sum + m.predictions.length,
			0,
		),
	)

	protected percent(s: VersionStats): number {
		return Math.round((s.correct / s.total) * 100)
	}

	/** The pick has its own colour (1 / X / 2) until the match is settled; then green (hit) or red (miss). */
	protected pickClass(match: Match, p: Prediction): string {
		const base =
			'inline-grid size-8 place-items-center rounded-lg text-sm font-bold'
		if (match.actualOutcome) {
			return p.pick === match.actualOutcome
				? `${base} bg-success/15 text-success`
				: `${base} bg-destructive/10 text-destructive`
		}
		switch (p.pick) {
			case '1':
				return `${base} bg-indigo-500/15 text-indigo-700`
			case '2':
				return `${base} bg-violet-500/15 text-violet-700`
			case 'X':
				return `${base} bg-slate-500/15 text-slate-700`
			default:
				return `${base} bg-muted text-foreground`
		}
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
