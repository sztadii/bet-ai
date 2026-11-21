import type { Prediction } from '../models'

type PredictionLike = Pick<Prediction, 'score' | 'pick' | 'confidence'>

export interface PredictionParts {
	/** The predicted score (e.g. "3:1"); when the agent did not give one, the 1/X/2 pick. */
	result: string
	/** Confidence with a percent sign (e.g. "70%"). */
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

/** A single line of text, e.g. "3:1 (70%)". */
export function predictionLabel(
	p: PredictionLike | null | undefined,
): string | null {
	const parts = predictionParts(p)
	if (!parts) return null
	return parts.confidence
		? `${parts.result} (${parts.confidence})`
		: parts.result
}
