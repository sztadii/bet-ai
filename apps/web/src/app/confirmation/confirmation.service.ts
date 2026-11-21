import { Injectable, inject } from '@angular/core'
import { BRN_ALERT_DIALOG_DEFAULT_OPTIONS } from '@spartan-ng/brain/alert-dialog'
import { BrnDialogService, cssClassesToArray } from '@spartan-ng/brain/dialog'
import { hlmAlertDialogOverlayClass } from '@spartan-ng/helm/alert-dialog'
import { firstValueFrom } from 'rxjs'
import {
	ConfirmationDialog,
	type ConfirmationOptions,
} from './confirmation-dialog'

export type {
	ConfirmationIcon,
	ConfirmationOptions,
} from './confirmation-dialog'

/**
 * Modal potwierdzenia wywoływany jednym wywołaniem:
 *
 * ```ts
 * if (!(await this.confirmation.confirm({ title: 'Usunąć?', destructive: true }))) return
 * ```
 */
@Injectable({ providedIn: 'root' })
export class ConfirmationService {
	private readonly dialog = inject(BrnDialogService)

	/** `true` po zatwierdzeniu, `false` po „Anuluj" lub Esc. */
	async confirm(options: ConfirmationOptions): Promise<boolean> {
		const ref = this.dialog.open<ConfirmationOptions, boolean>(
			ConfirmationDialog,
			undefined,
			options,
			{
				...BRN_ALERT_DIALOG_DEFAULT_OPTIONS,
				backdropClass: cssClassesToArray(hlmAlertDialogOverlayClass),
			},
		)
		return (
			(await firstValueFrom(ref.closed$, { defaultValue: undefined })) === true
		)
	}
}
