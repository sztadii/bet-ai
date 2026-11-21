export interface DiffLine {
	type: 'same' | 'add' | 'del'
	text: string
}

/** Pusty tekst to zero linii (a nie jedna pusta), żeby diff z pustym tekstem nie liczył fałszywego `−1`. */
function toLines(text: string): string[] {
	return text === '' ? [] : text.split('\n')
}

/**
 * Różnica między dwoma tekstami linia po linii (najdłuższy wspólny podciąg).
 * Prompty mają kilkadziesiąt linii, więc pełna tablica LCS (O(n*m)) jest tu w zupełności wystarczająca.
 */
export function diffLines(before: string, after: string): DiffLine[] {
	const a = toLines(before)
	const b = toLines(after)
	const lcs = Array.from({ length: a.length + 1 }, () =>
		new Array<number>(b.length + 1).fill(0),
	)
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lcs[i][j] =
				a[i] === b[j]
					? lcs[i + 1][j + 1] + 1
					: Math.max(lcs[i + 1][j], lcs[i][j + 1])
		}
	}

	const out: DiffLine[] = []
	let i = 0
	let j = 0
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			out.push({ type: 'same', text: a[i] })
			i++
			j++
		} else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
			out.push({ type: 'del', text: a[i++] })
		} else {
			out.push({ type: 'add', text: b[j++] })
		}
	}
	while (i < a.length) out.push({ type: 'del', text: a[i++] })
	while (j < b.length) out.push({ type: 'add', text: b[j++] })
	return out
}
