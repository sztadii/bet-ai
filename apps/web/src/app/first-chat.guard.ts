import { inject } from '@angular/core'
import { type CanActivateFn, Router } from '@angular/router'
import { ApiService } from './api.service'

/**
 * `/chat` always redirects to the first (newest) chat in the list; when there is none, it
 * creates one. This way the chat page is never "empty" and needs no separate
 * "pick a chat" view.
 */
export const firstChatGuard: CanActivateFn = async () => {
	const api = inject(ApiService)
	const router = inject(Router)
	const [first] = await api.listChats()
	const chat = first ?? (await api.createChat())
	return router.createUrlTree(['/chat', chat.id])
}
