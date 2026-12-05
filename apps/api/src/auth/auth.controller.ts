import { Controller, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { loginSchema, registerSchema, requestOtpSchema, resetPasswordSchema, verifyIdentifierSchema } from '@yianen/validation';
import type { z } from 'zod';
import { Public } from '../access/decorators';
import { ApiZodBody, openApiSchema, ZBody } from '../common/zod';
import { API_ENV, type ApiEnv } from '../config/env';
import { clientInfo } from '../security/client-info';
import { RateLimit } from '../security/rate-limit';
import { acceptedSchema, okSchema, tokenResponseSchema } from './auth.responses';
import { AuthService } from './auth.service';
import { clearAuthCookies, readRefreshCookie, setAuthCookies } from './cookies';
import { SessionService } from './session.service';

const ACCEPTED = { status: 'accepted' as const, message: 'Si les informations sont valides, un code vous a été envoyé.' };

@ApiTags('Authentification')
@Public()
@Controller('auth')
export class AuthController {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv, private readonly auth: AuthService, private readonly sessions: SessionService) {}

  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ operationId: 'authRegister', summary: 'Créer un compte client (un code de vérification est envoyé)' })
  @ApiZodBody(registerSchema)
  @ApiAcceptedResponse({ schema: openApiSchema(acceptedSchema, 'output') })
  @RateLimit({ name: 'register-ip', limit: 10, windowSeconds: 3600, by: ['ip'] })
  async register(@ZBody(registerSchema) body: z.output<typeof registerSchema>, @Req() req: Request) {
    await this.auth.register(body, clientInfo(req));
    return ACCEPTED;
  }

  @Post('otp')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ operationId: 'authRequestOtp', summary: 'Recevoir un code (vérification du compte ou mot de passe oublié)' })
  @ApiZodBody(requestOtpSchema)
  @ApiAcceptedResponse({ schema: openApiSchema(acceptedSchema, 'output') })
  @RateLimit({ name: 'otp-ip', limit: 20, windowSeconds: 3600, by: ['ip'] }, { name: 'otp-target', limit: 5, windowSeconds: 3600, by: ['body:identifier'] })
  async requestOtp(@ZBody(requestOtpSchema) body: z.output<typeof requestOtpSchema>, @Req() req: Request) {
    await this.auth.requestCode(body.identifier, body.purpose, clientInfo(req));
    return ACCEPTED;
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'authVerify', summary: 'Confirmer un e-mail ou un téléphone avec le code reçu' })
  @ApiZodBody(verifyIdentifierSchema)
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  @RateLimit({ name: 'verify-target', limit: 10, windowSeconds: 900, by: ['body:identifier'] })
  async verify(@ZBody(verifyIdentifierSchema) body: z.output<typeof verifyIdentifierSchema>, @Req() req: Request) {
    await this.auth.verifyIdentifier(body.identifier, body.code, clientInfo(req));
    return { status: 'ok' as const };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'authLogin', summary: 'Connexion (e-mail ou téléphone + mot de passe)' })
  @ApiZodBody(loginSchema)
  @ApiOkResponse({ schema: openApiSchema(tokenResponseSchema, 'output'), description: 'Jeton d’accès + cookie httpOnly de rafraîchissement' })
  @RateLimit({ name: 'login-ip', limit: 30, windowSeconds: 900, by: ['ip'] }, { name: 'login-target', limit: 10, windowSeconds: 900, by: ['body:identifier'] })
  async login(@ZBody(loginSchema) body: z.output<typeof loginSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { tokens, user } = await this.auth.login(body.identifier, body.password, clientInfo(req));
    setAuthCookies(res, this.env, tokens.refreshToken, tokens.refreshExpiresAt);
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn, user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'authRefresh', summary: 'Nouveau jeton d’accès (cookie de rafraîchissement + en-tête X-CSRF-Token)' })
  @ApiOkResponse({ schema: openApiSchema(tokenResponseSchema, 'output') })
  @RateLimit({ name: 'refresh-ip', limit: 120, windowSeconds: 900, by: ['ip'] })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const tokens = await this.sessions.rotate(readRefreshCookie(req), clientInfo(req));
      setAuthCookies(res, this.env, tokens.refreshToken, tokens.refreshExpiresAt);
      return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
    } catch (e) {
      if ((e as { status?: number }).status === 401) clearAuthCookies(res, this.env);
      throw e;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'authLogout', summary: 'Déconnexion de la session courante' })
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    let token: string | null = null;
    try { token = readRefreshCookie(req); } catch (e) { if ((e as { status?: number }).status === 403) throw e; }
    if (token) await this.sessions.revokeByRefreshToken(token);
    clearAuthCookies(res, this.env);
    return { status: 'ok' as const };
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'authResetPassword', summary: 'Nouveau mot de passe avec le code reçu (toutes les sessions sont fermées)' })
  @ApiZodBody(resetPasswordSchema)
  @ApiOkResponse({ schema: openApiSchema(okSchema, 'output') })
  @RateLimit({ name: 'reset-target', limit: 10, windowSeconds: 900, by: ['body:identifier'] })
  async reset(@ZBody(resetPasswordSchema) body: z.output<typeof resetPasswordSchema>, @Req() req: Request) {
    await this.auth.resetPassword(body.identifier, body.code, body.newPassword, clientInfo(req));
    return { status: 'ok' as const };
  }
}
