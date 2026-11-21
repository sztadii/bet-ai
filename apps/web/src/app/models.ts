export type Pick = '1' | 'X' | '2'

export interface PromptVersion {
	id: number
	version: number
	content: string
	isActive: boolean
	createdAt: string
	/** Ile rozmów używa tej wersji (z nimi nie da się jej usunąć). */
	chatCount: number
}

export interface ModelOption {
	id: string
	label: string
}

export interface AgentInfo {
	models: ModelOption[]
	defaultModel: string
	footer: string
}

/** Wersja promptu wraz z modelem, na którym działa sesja czatu. */
export interface VersionRef {
	id: number
	version: number
	model: string
}

export interface Prediction {
	id: number
	sessionId: string
	matchId: number
	promptVersion: VersionRef
	pick: Pick | null
	score: string | null
	confidence: number | null
	summary: string | null
	updatedAt: string
}

export interface Match {
	id: number
	home: string
	away: string
	competition: string | null
	kickoffDate: string | null
	actualOutcome: Pick | null
	predictions: Prediction[]
}

export interface VersionStats {
	promptVersionId: number
	version: number
	model: string
	total: number
	correct: number
}

export interface Message {
	id: number
	role: 'user' | 'assistant'
	content: string
	createdAt: string
}

export interface ChatSummary {
	id: string
	title: string
	createdAt: string
	/** po wysłaniu pierwszej wiadomości wersja promptu i model są zablokowane */
	locked: boolean
	/** agent właśnie odpowiada - po odświeżeniu strony można się podpiąć pod jego odpowiedź */
	running: boolean
	promptVersion: VersionRef
	prediction: Prediction | null
}

export interface Chat extends ChatSummary {
	messages: Message[]
}

export type ChatStreamEvent =
	| { type: 'delta'; text: string }
	| { type: 'done'; message: Message; chat: ChatSummary }
	| { type: 'error'; message: string }
