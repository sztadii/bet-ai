import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog'
import {
	HlmAlertDialogAction,
	HlmAlertDialogCancel,
	HlmAlertDialogContent,
	HlmAlertDialogDescription,
	HlmAlertDialogTitle,
} from '@spartan-ng/helm/alert-dialog'

export interface ConfirmationOptions {
	title: string
	description?: string
	/** Defaults to "Confirm". */
	confirmLabel?: string
	/** Defaults to "Cancel". */
	cancelLabel?: string
	/** Red variant for operations that cannot be undone. */
	destructive?: boolean
}

/** Content of the modal opened by `ConfirmationService`; do not use it directly. */
@Component({
	selector: 'app-confirmation-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		HlmAlertDialogContent,
		HlmAlertDialogTitle,
		HlmAlertDialogDescription,
		HlmAlertDialogCancel,
		HlmAlertDialogAction,
	],
	templateUrl: './confirmation-dialog.html',
})
export class ConfirmationDialog {
	private readonly dialogRef = inject<BrnDialogRef<boolean>>(BrnDialogRef)

	protected readonly options = injectBrnDialogContext<ConfirmationOptions>()
	protected confirm() {
		this.dialogRef.close(true)
	}
}
