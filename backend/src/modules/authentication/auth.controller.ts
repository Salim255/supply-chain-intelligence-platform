import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { CSRF_COOKIE, SESSION_COOKIE } from '../../common/auth/cookies';
import { CurrentAuth, Public } from '../../common/auth/decorators';
import type { AuthContext, AuthenticatedRequest } from '../../common/auth/request-context';
import { ChangePasswordDto, CurrentUserView, LoginDto, SwitchOrganizationDto } from './auth.dto';
import { AuthService } from './auth.service';
import { generateToken, IssuedSession } from './session.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private baseCookie(): CookieOptions {
    return { sameSite: 'lax', secure: this.config.COOKIE_SECURE, path: '/' };
  }

  private setSessionCookies(res: Response, session: IssuedSession): void {
    // Persistent cookie only when "remember" was chosen; otherwise a browser-session cookie.
    const maxAge = session.remember ? session.expiresAt.getTime() - Date.now() : undefined;
    res.cookie(SESSION_COOKIE, session.token, { ...this.baseCookie(), httpOnly: true, maxAge });
    res.cookie(CSRF_COOKIE, session.csrfToken, { ...this.baseCookie(), httpOnly: false, maxAge });
  }

  @Public()
  @Get('csrf')
  @ApiOperation({ summary: 'Issue an anonymous CSRF cookie (needed before login)' })
  csrf(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response): { ok: true } {
    // Authenticated sessions already have a session-bound token; do not overwrite it.
    if (!req.auth) {
      res.cookie(CSRF_COOKIE, generateToken(), { ...this.baseCookie(), httpOnly: false });
    }
    return { ok: true };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Log in with email and password; sets the HttpOnly session cookie' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CurrentUserView> {
    const session = await this.auth.login({
      email: dto.email,
      password: dto.password,
      remember: dto.remember ?? false,
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, session);
    return this.auth.currentUser(session.userId, session.sessionId);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Revoke the current session and clear cookies' })
  async logout(@CurrentAuth() ctx: AuthContext, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(ctx);
    res.clearCookie(SESSION_COOKIE, this.baseCookie());
    res.clearCookie(CSRF_COOKIE, this.baseCookie());
  }

  @Get('me')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'The authenticated user, memberships, active organization and permissions' })
  me(@CurrentAuth() ctx: AuthContext): Promise<CurrentUserView> {
    return this.auth.currentUser(ctx.userId, ctx.sessionId);
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Change own password; other sessions are revoked' })
  async changePassword(@CurrentAuth() ctx: AuthContext, @Body() dto: ChangePasswordDto): Promise<void> {
    await this.auth.changePassword(ctx, dto.currentPassword, dto.newPassword);
  }

  @Post('switch-organization')
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Change the active organization of the current session' })
  async switchOrganization(
    @CurrentAuth() ctx: AuthContext,
    @Body() dto: SwitchOrganizationDto,
  ): Promise<CurrentUserView> {
    await this.auth.switchOrganization(ctx, dto.organizationId);
    return this.auth.currentUser(ctx.userId, ctx.sessionId);
  }
}
