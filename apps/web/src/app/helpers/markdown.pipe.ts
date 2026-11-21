import { Pipe, type PipeTransform } from '@angular/core'
import { marked } from 'marked'

/**
 * Turns the agent's markdown answer into HTML. The result goes into `[innerHTML]`, which Angular
 * sanitizes (removes scripts and unsafe attributes). Links open in a new tab.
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
