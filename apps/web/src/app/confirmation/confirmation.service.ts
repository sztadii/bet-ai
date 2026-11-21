import { Injectable, inject } from '@angular/core'
import { BRN_ALERT_DIALOG_DEFAULT_OPTIONS } from '@spartan-ng/brain/alert-dialog'
import { BrnDialogService, cssClassesToArray } from '@spartan-ng/brain/dialog'
import { firstValueFrom } from 'rxjs'
import {
	ConfirmationDialog,
	type ConfirmationOptions,
} from './confirmation-dialog'

export type { ConfirmationOptions } from './confirmation-dialog'

/** A light backdrop behind the modal (instead of a heavy, dark veil) so it fits the light UI. */
const OVERLAY_CLASS =
	'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 isolate bg-foreground/20 duration-150 supports-backdrop-filter:backdrop-blur-[3px]'

/**
 * Confirmation modal opened with a single call:
 *
 * ```ts
 * if (!(await this.confirmation.confirm({ title: 'Delete?', destructive: true }))) return
 * ```
 */
@Injectable({ providedIn: 'root' })
export class ConfirmationService {
	private readonly dialog = inject(BrnDialogService)

	/** `true` when confirmed, `false` on "Cancel" or Esc. */
	async confirm(options: ConfirmationOptions): Promise<boolean> {
		const ref = this.dialog.open<ConfirmationOptions, boolean>(
			ConfirmationDialog,
			undefined,
			options,
			{
				...BRN_ALERT_DIALOG_DEFAULT_OPTIONS,
				backdropClass: cssClassesToArray(OVERLAY_CLASS),
			},
		)
		return (
			(await firstValueFrom(ref.closed$, { defaultValue: undefined })) === true
		)
	}
}
