import { Pipe, type PipeTransform } from '@angular/core'
import { marked } from 'marked'

/**
 * Zamienia markdown odpowiedzi agenta na HTML. Wynik trafia do `[innerHTML]`, które Angular
 * sanityzuje (usuwa skrypty i niebezpieczne atrybuty). Linki otwierają się w nowej karcie.
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
	transform(value: string | null | undefined): string {
		if (!value) return ''
		const html = marked.parse(value, {
			async: false,
			gfm: true,
			breaks: true,
		}) as string
		return html.replaceAll(
			'<a ',
			'<a target="_blank" rel="noopener noreferrer" ',
		)
	}
}
