import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog'
import {
	HlmAlertDialogAction,
	HlmAlertDialogCancel,
	HlmAlertDialogContent,
	HlmAlertDialogDescription,
	HlmAlertDialogTitle,
} from '@spartan-ng/helm/alert-dialog'

export type ConfirmationIcon = 'trash' | 'warning' | 'question'

export interface ConfirmationOptions {
	title: string
	description?: string
	/** Defaults to "Confirm". */
	confirmLabel?: string
	/** Defaults to "Cancel". */
	cancelLabel?: string
	/** Red variant for operations that cannot be undone. */
	destructive?: boolean
	/** Defaults to "warning" for destructive dialogs, "question" otherwise. */
	icon?: ConfirmationIcon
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
	protected readonly icon: ConfirmationIcon =
		this.options.icon ?? (this.options.destructive ? 'warning' : 'question')
	protected readonly tileClass = this.options.destructive
		? 'bg-destructive/10 text-destructive'
		: 'bg-primary/10 text-primary'

	protected confirm() {
		this.dialogRef.close(true)
	}
}
