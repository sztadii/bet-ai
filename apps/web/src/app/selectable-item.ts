/**
 * Wspólny wygląd zaznaczalnych elementów list (sidebar czatów, wersje promptu):
 * bez ramki, zaznaczenie to delikatne tło w kolorze akcentu.
 */
export function selectableItem(selected: boolean): string {
	const base =
		'rounded-lg px-3 py-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
	return `${base} ${selected ? 'bg-primary/10' : 'hover:bg-muted'}`
}
