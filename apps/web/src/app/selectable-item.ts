/**
 * Wspólny wygląd zaznaczalnych elementów list (sidebar czatów, wersje promptu):
 * białe kafelki z lekkim cieniem (widać, że to klikalne), bez ramek; najechanie to blady odcień
 * akcentu, a zaznaczenie mocniejszy (plakietki na tle `bg-muted` zostają czytelne).
 */
export function selectableItem(selected: boolean): string {
	const base =
		'rounded-lg px-3 py-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
	return `${base} ${selected ? 'bg-primary/15' : 'bg-card shadow-xs hover:bg-primary/5'}`
}
