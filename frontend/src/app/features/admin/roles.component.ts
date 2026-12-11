import { Component, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { ErrorStateComponent, LoadingComponent } from '../../shared/components/data-table';
import { PageHeaderComponent } from '../../shared/components/page';

interface RoleView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  memberCount: number;
}

@Component({
  selector: 'app-roles',
  imports: [PageHeaderComponent, LoadingComponent, ErrorStateComponent],
  template: `
    <div class="page">
      <app-page-header
        title="Roles"
        subtitle="System roles and the permissions they grant within an organization"
      />
      @if (error()) {
        <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
      } @else if (!roles()) {
        <div class="card"><app-loading /></div>
      } @else {
        <div class="roles">
          @for (role of roles(); track role.id) {
            <section class="card">
              <div class="card-header">
                <div>
                  <h2>{{ role.name }}</h2>
                  <p class="subtle">{{ role.description }}</p>
                </div>
                <span class="badge"
                  >{{ role.memberCount }} member{{ role.memberCount === 1 ? '' : 's' }}</span
                >
              </div>
              <div class="card-body">
                <ul class="perms">
                  @for (p of role.permissions; track p) {
                    <li>
                      <code>{{ p }}</code>
                    </li>
                  }
                </ul>
              </div>
            </section>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .roles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: var(--space-4);
    }
    .perms {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
    }
    .perms code {
      display: inline-block;
      padding: 2px 6px;
      border-radius: var(--radius-sm);
      background: var(--color-surface-sunken);
      font-size: var(--text-xs);
    }
  `,
})
export class RolesComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly roles = signal<RoleView[] | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.roles.set(await firstValueFrom(this.api.get<RoleView[]>('/roles')));
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }
}
