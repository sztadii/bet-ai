import type { Prediction } from './models'

/** Przewidywany wynik z pewnością, np. „3:1 (70%)"; bez wyniku pokazuje typ 1/X/2. */
export function predictionLabel(
	p: Pick<Prediction, 'score' | 'pick' | 'confidence'> | null | undefined,
): string | null {
	const result = p?.score ?? p?.pick
	if (!p || !result) return null
	return p.confidence === null ? result : `${result} (${p.confidence}%)`
}
