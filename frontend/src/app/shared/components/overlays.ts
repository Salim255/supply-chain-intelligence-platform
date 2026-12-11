import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ConfirmService } from '../../core/ui/confirm.service';
import { ToastService } from '../../core/ui/toast.service';
import { Check, CircleAlert, Info, AlertTriangle, X } from '../icons';

/** Toast notifications (aria-live polite region). */
@Component({
  selector: 'app-toast-host',
  imports: [LucideAngularModule],
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class]="'toast toast-' + t.kind" role="status">
          <lucide-icon [img]="iconFor(t.kind)" [size]="18" />
          <span class="msg">{{ t.message }}</span>
          <button
            class="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Dismiss"
            (click)="toast.dismiss(t.id)"
          >
            <lucide-icon [img]="X" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts {
      position: fixed;
      right: var(--space-4);
      bottom: var(--space-4);
      z-index: var(--z-toast);
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      max-width: min(420px, calc(100vw - 2rem));
    }
    .toast {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
      background: var(--color-surface-raised);
      border: var(--border-width) solid var(--color-border);
      border-left: 4px solid var(--color-info);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-lg);
    }
    .toast-success {
      border-left-color: var(--color-success);
    }
    .toast-success lucide-icon {
      color: var(--color-success);
    }
    .toast-error {
      border-left-color: var(--color-danger);
    }
    .toast-error lucide-icon {
      color: var(--color-danger);
    }
    .toast-warning {
      border-left-color: var(--color-warning);
    }
    .toast-warning lucide-icon {
      color: var(--color-warning);
    }
    .msg {
      flex: 1;
    }
  `,
})
export class ToastHostComponent {
  readonly toast = inject(ToastService);
  readonly X = X;
  iconFor(kind: string) {
    return kind === 'success'
      ? Check
      : kind === 'error'
        ? CircleAlert
        : kind === 'warning'
          ? AlertTriangle
          : Info;
  }
}

/** Accessible modal dialog with Escape-to-close and initial focus. */
@Component({
  selector: 'app-modal',
  imports: [LucideAngularModule],
  template: `
    <div class="backdrop" aria-hidden="true"></div>
    <div
      class="dialog card"
      role="dialog"
      aria-modal="true"
      [attr.aria-labelledby]="titleId"
      [style.max-width]="width()"
      #dialog
      tabindex="-1"
    >
      <div class="card-header">
        <h2 [id]="titleId">{{ title() }}</h2>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label="Close dialog"
          (click)="closed.emit()"
        >
          <lucide-icon [img]="X" [size]="18" />
        </button>
      </div>
      <div class="card-body body"><ng-content /></div>
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 6vh var(--space-4) var(--space-4);
      overflow-y: auto;
    }
    .backdrop {
      position: fixed;
      inset: 0;
      background: var(--overlay);
    }
    .dialog {
      position: relative;
      width: 100%;
      box-shadow: var(--shadow-lg);
      outline: none;
    }
    .body {
      max-height: calc(88vh - 70px);
      overflow-y: auto;
    }
  `,
})
export class ModalComponent implements AfterViewInit {
  readonly title = input.required<string>();
  readonly width = input('560px');
  readonly closed = output<void>();
  readonly X = X;
  readonly titleId = `modal-title-${Math.random().toString(36).slice(2, 8)}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');
  private readonly previouslyFocused = document.activeElement as HTMLElement | null;

  ngAfterViewInit(): void {
    const el = this.dialog().nativeElement;
    const first = el.querySelector<HTMLElement>('[data-autofocus], input, select, textarea');
    (first ?? el).focus();
  }

  /** Clicking the dimmed backdrop closes the dialog (Escape does the same for keyboard users). */
  @HostListener('click', ['$event'])
  onBackdropClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('backdrop')) this.closed.emit();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
    this.previouslyFocused?.focus?.();
  }
}

/** Global confirmation dialog driven by ConfirmService. */
@Component({
  selector: 'app-confirm-host',
  imports: [ModalComponent],
  template: `
    @if (confirm.pending(); as p) {
      <app-modal [title]="p.title" width="440px" (closed)="confirm.answer(false)">
        <p class="message">{{ p.message }}</p>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" (click)="confirm.answer(false)">
            {{ p.cancelLabel ?? 'Cancel' }}
          </button>
          <button
            type="button"
            class="btn"
            [class.btn-danger]="p.danger"
            [class.btn-primary]="!p.danger"
            (click)="confirm.answer(true)"
            data-autofocus
          >
            {{ p.confirmLabel ?? 'Confirm' }}
          </button>
        </div>
      </app-modal>
    }
  `,
  styles: `
    .message {
      color: var(--color-text-muted);
    }
  `,
})
export class ConfirmHostComponent {
  readonly confirm = inject(ConfirmService);
}
