import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { CircleAlert, ShieldCheck } from '../../shared/icons';

@Component({
  selector: 'app-forbidden',
  imports: [RouterLink, LucideAngularModule],
  template: `
    <div class="card state">
      <lucide-icon [img]="ShieldCheck" [size]="40" />
      <h1>Access denied</h1>
      <p class="muted">
        Your role in this organization does not include permission to view this page.
      </p>
      <a class="btn btn-primary" routerLink="/dashboard">Back to dashboard</a>
    </div>
  `,
  styles: `
    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-12) var(--space-6);
      text-align: center;
      max-width: 560px;
      margin: var(--space-8) auto;
    }
    lucide-icon {
      color: var(--color-warning);
    }
  `,
})
export class ForbiddenComponent {
  readonly ShieldCheck = ShieldCheck;
}

@Component({
  selector: 'app-not-found',
  imports: [RouterLink, LucideAngularModule],
  template: `
    <div class="card state">
      <lucide-icon [img]="CircleAlert" [size]="40" />
      <h1>Page not found</h1>
      <p class="muted">The page you requested does not exist or has moved.</p>
      <a class="btn btn-primary" routerLink="/dashboard">Back to dashboard</a>
    </div>
  `,
  styles: `
    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-12) var(--space-6);
      text-align: center;
      max-width: 560px;
      margin: var(--space-8) auto;
    }
    lucide-icon {
      color: var(--color-text-subtle);
    }
  `,
})
export class NotFoundComponent {
  readonly CircleAlert = CircleAlert;
}
