/**
 * Shared look of selectable list items (chat sidebar, prompt versions):
 * white tiles with a light shadow (clearly clickable), no borders; hover is a pale tint of the
 * accent and selection a stronger one (badges on a `bg-muted` background stay legible).
 */
export function selectableItem(selected: boolean): string {
	const base =
		'rounded-lg px-3 py-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
	return `${base} ${selected ? 'bg-primary/15' : 'bg-card shadow-xs hover:bg-primary/5'}`
}
