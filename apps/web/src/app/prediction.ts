import type { Prediction } from './models'

type PredictionLike = Pick<Prediction, 'score' | 'pick' | 'confidence'>

export interface PredictionParts {
	/** Przewidywany wynik (np. „3:1"); gdy agent go nie podał, typ 1/X/2. */
	result: string
	/** Pewność z procentem (np. „70%"). */
	confidence: string | null
}

export function predictionParts(
	p: PredictionLike | null | undefined,
): PredictionParts | null {
	const result = p?.score ?? p?.pick
	if (!p || !result) return null
	return {
		result,
		confidence: p.confidence === null ? null : `${p.confidence}%`,
	}
}

/** Jedna linia tekstu, np. „3:1 (70%)". */
export function predictionLabel(
	p: PredictionLike | null | undefined,
): string | null {
	const parts = predictionParts(p)
	if (!parts) return null
	return parts.confidence
		? `${parts.result} (${parts.confidence})`
		: parts.result
}
