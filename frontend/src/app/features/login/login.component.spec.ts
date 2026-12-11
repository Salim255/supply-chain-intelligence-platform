import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LoginComponent } from './login.component';

/** Let pending promise chains (firstValueFrom -> state -> navigation) complete. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(LoginComponent);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  function fill(email: string, password: string): void {
    const emailInput = el.querySelector<HTMLInputElement>('#email')!;
    const passwordInput = el.querySelector<HTMLInputElement>('#password')!;
    emailInput.value = email;
    emailInput.dispatchEvent(new Event('input'));
    passwordInput.value = password;
    passwordInput.dispatchEvent(new Event('input'));
  }

  it('does not call the API and shows validation messages for an empty form', () => {
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Email is required.');
    expect(el.textContent).toContain('Password is required.');
    http.expectNone('/api/v1/auth/login');
  });

  it('rejects an invalid email address', () => {
    fill('not-an-email', 'whatever-123');
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Enter a valid email address.');
  });

  it('fetches a CSRF cookie, posts credentials and navigates to the dashboard', async () => {
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    fill('admin@example.test', 'Correct-Horse-42');
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    expect(fixture.componentInstance.submitting()).toBeTrue();

    http.expectOne('/api/v1/auth/csrf').flush({ ok: true });
    await settle();
    const login = http.expectOne('/api/v1/auth/login');
    expect(login.request.method).toBe('POST');
    expect(login.request.body).toEqual({
      email: 'admin@example.test',
      password: 'Correct-Horse-42',
      remember: false,
    });
    login.flush({
      user: { id: '1' },
      permissions: [],
      organizations: [],
      activeOrganization: null,
    });
    await settle();
    expect(navigate).toHaveBeenCalledWith('/dashboard');
  });

  it('shows a generic error message and clears the password after a 401', async () => {
    fill('admin@example.test', 'Wrong-password-1');
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    http.expectOne('/api/v1/auth/csrf').flush({ ok: true });
    await settle();
    http
      .expectOne('/api/v1/auth/login')
      .flush(
        { message: 'Invalid email or password', error: 'UNAUTHENTICATED' },
        { status: 401, statusText: 'Unauthorized' },
      );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid=login-error]')?.textContent).toContain(
      'Invalid email or password.',
    );
    expect(fixture.componentInstance.form.controls.password.value).toBe('');
    expect(fixture.componentInstance.submitting()).toBeFalse();
  });

  it('toggles password visibility', () => {
    const input = el.querySelector<HTMLInputElement>('#password')!;
    expect(input.type).toBe('password');
    el.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!.click();
    fixture.detectChanges();
    expect(input.type).toBe('text');
  });
});
