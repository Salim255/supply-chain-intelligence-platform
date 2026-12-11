import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { PageHeaderComponent } from '../../shared/components/page';

/**
 * Milestone 3 dashboard: session and organization information only.
 * Operational metrics are added in Milestone 6 once the business modules exist.
 */
@Component({
  selector: 'app-dashboard',
  imports: [PageHeaderComponent, DatePipe],
  template: `
    <div class="page">
      <app-page-header title="Dashboard" [subtitle]="auth.activeOrganization()?.name" />
      @if (auth.currentUser(); as me) {
        <section class="card">
          <div class="card-header"><h2>Your session</h2></div>
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Signed in as</dt>
                <dd>{{ me.user.fullName }} ({{ me.user.email }})</dd>
              </div>
              <div>
                <dt>Organization</dt>
                <dd>{{ me.activeOrganization?.name ?? '—' }}</dd>
              </div>
              <div>
                <dt>Session expires</dt>
                <dd>{{ me.session.expiresAt | date: 'medium' }}</dd>
              </div>
              <div>
                <dt>Permissions</dt>
                <dd>{{ me.permissions.length }}</dd>
              </div>
            </dl>
          </div>
        </section>
      }
    </div>
  `,
})
export class DashboardComponent {
  readonly auth = inject(AuthService);
}
