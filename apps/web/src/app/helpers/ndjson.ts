/**
 * Fetches a URL that answers with NDJSON (one JSON value per line) and yields each value as it
 * arrives. A `204 No Content` yields nothing; any other non-2xx status throws an Error carrying the
 * `message` from the server's JSON body. Stopping the iteration early cancels the request body.
 */
export async function* fetchNdjson<T>(
	url: string,
	init?: RequestInit,
): AsyncGenerator<T> {
	const response = await fetch(url, init)
	if (response.status === 204) return
	if (!response.ok || !response.body) throw await responseError(response)
	yield* parseNdjson<T>(response.body)
}

/** Splits a byte stream into lines and parses every non-empty one as JSON. */
export async function* parseNdjson<T>(
	body: ReadableStream<BufferSource>,
): AsyncGenerator<T> {
	const reader = body.pipeThrough(new TextDecoderStream()).getReader()
	let buffer = ''
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			buffer += value
			const lines = buffer.split('\n')
			buffer = lines.pop() ?? ''
			for (const line of lines) if (line.trim()) yield JSON.parse(line) as T
		}
		// the last value does not have to end with a newline
		if (buffer.trim()) yield JSON.parse(buffer) as T
	} finally {
		await reader.cancel().catch(() => {})
	}
}

async function responseError(response: Response): Promise<Error> {
	const body = (await response.json().catch(() => null)) as {
		message?: string
	} | null
	return new Error(body?.message ?? `Error ${response.status}`)
}
