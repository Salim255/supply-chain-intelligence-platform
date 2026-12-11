import { AfterViewInit, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ApiError } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/ui/theme.service';
import { CircleAlert, Eye, EyeOff, Moon, Sun } from '../../shared/icons';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, LucideAngularModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent implements AfterViewInit {
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly theme = inject(ThemeService);

  readonly icons = { Eye, EyeOff, CircleAlert, Sun, Moon };
  readonly showPassword = signal(false);
  readonly submitting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(256)]],
    remember: [false],
  });

  ngAfterViewInit(): void {
    // Programmatic initial focus on the only task of this page (keyboard users can type immediately).
    this.emailInput()?.nativeElement.focus();
  }

  async submit(): Promise<void> {
    this.errorMessage.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    const { email, password, remember } = this.form.getRawValue();
    try {
      await this.auth.login(email.trim(), password, remember);
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      // Only allow in-app relative return URLs (no open redirects).
      const target =
        returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//')
          ? returnUrl
          : '/dashboard';
      await this.router.navigateByUrl(target);
    } catch (error) {
      const apiError = ApiError.from(error);
      this.errorMessage.set(
        apiError.status === 401
          ? 'Invalid email or password.'
          : apiError.status === 429
            ? 'Too many sign-in attempts. Please wait a minute and try again.'
            : apiError.message,
      );
      this.form.controls.password.reset('');
    } finally {
      this.submitting.set(false);
    }
  }
}
