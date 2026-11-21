import { inject } from '@angular/core'
import { type CanActivateFn, Router } from '@angular/router'
import { ApiService } from './api.service'

/**
 * `/chat` zawsze kieruje do pierwszego (najnowszego) czatu z listy; gdy nie ma żadnego,
 * zakłada pierwszy. Dzięki temu strona czatu nigdy nie jest "pusta" i nie potrzebuje
 * osobnego widoku "wybierz czat".
 */
export const firstChatGuard: CanActivateFn = async () => {
	const api = inject(ApiService)
	const router = inject(Router)
	const [first] = await api.listChats()
	const chat = first ?? (await api.createChat())
	return router.createUrlTree(['/chat', chat.id])
}
