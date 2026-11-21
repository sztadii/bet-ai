import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog'
import {
	HlmAlertDialogAction,
	HlmAlertDialogCancel,
	HlmAlertDialogContent,
	HlmAlertDialogDescription,
	HlmAlertDialogFooter,
	HlmAlertDialogHeader,
	HlmAlertDialogMedia,
	HlmAlertDialogTitle,
} from '@spartan-ng/helm/alert-dialog'

export type ConfirmationIcon = 'trash' | 'warning' | 'question'

export interface ConfirmationOptions {
	title: string
	description?: string
	/** Domyślnie „Potwierdź". */
	confirmLabel?: string
	/** Domyślnie „Anuluj". */
	cancelLabel?: string
	/** Czerwony wariant dla operacji, których nie da się cofnąć. */
	destructive?: boolean
	/** Domyślnie „warning" dla destructive, w przeciwnym razie „question". */
	icon?: ConfirmationIcon
}

/** Zawartość modala otwieranego przez `ConfirmationService`; nie używaj jej bezpośrednio. */
@Component({
	selector: 'app-confirmation-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		HlmAlertDialogContent,
		HlmAlertDialogHeader,
		HlmAlertDialogMedia,
		HlmAlertDialogTitle,
		HlmAlertDialogDescription,
		HlmAlertDialogFooter,
		HlmAlertDialogCancel,
		HlmAlertDialogAction,
	],
	template: `
		<hlm-alert-dialog-content size="sm" class="data-[size=sm]:max-w-sm">
			<hlm-alert-dialog-header>
				<div hlmAlertDialogMedia class="my-2 size-auto bg-transparent">
					<span [class]="haloClass" class="grid size-14 place-items-center rounded-full ring-8">
						<svg
							viewBox="0 0 24 24"
							class="size-6"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							@switch (icon) {
								@case ('trash') {
									<path d="M3 6h18" />
									<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
									<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
									<path d="M10 11v6" />
									<path d="M14 11v6" />
								}
								@case ('warning') {
									<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
									<path d="M12 9v4" />
									<path d="M12 17h.01" />
								}
								@default {
									<circle cx="12" cy="12" r="10" />
									<path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
									<path d="M12 17h.01" />
								}
							}
						</svg>
					</span>
				</div>
				<h2 hlmAlertDialogTitle class="text-balance">{{ options.title }}</h2>
				@if (options.description) {
					<p hlmAlertDialogDescription>{{ options.description }}</p>
				}
			</hlm-alert-dialog-header>
			<hlm-alert-dialog-footer>
				<button hlmAlertDialogCancel size="lg">{{ options.cancelLabel ?? 'Anuluj' }}</button>
				@if (options.destructive) {
					<button
						hlmAlertDialogAction
						size="lg"
						class="bg-destructive text-white hover:bg-destructive/90"
						(click)="confirm()"
					>
						{{ options.confirmLabel ?? 'Potwierdź' }}
					</button>
				} @else {
					<button hlmAlertDialogAction size="lg" (click)="confirm()">
						{{ options.confirmLabel ?? 'Potwierdź' }}
					</button>
				}
			</hlm-alert-dialog-footer>
		</hlm-alert-dialog-content>
	`,
})
export class ConfirmationDialog {
	private readonly dialogRef = inject<BrnDialogRef<boolean>>(BrnDialogRef)

	protected readonly options = injectBrnDialogContext<ConfirmationOptions>()
	protected readonly icon: ConfirmationIcon =
		this.options.icon ?? (this.options.destructive ? 'warning' : 'question')
	protected readonly haloClass = this.options.destructive
		? 'bg-destructive/10 text-destructive ring-destructive/5'
		: 'bg-primary/10 text-primary ring-primary/5'

	protected confirm() {
		this.dialogRef.close(true)
	}
}
