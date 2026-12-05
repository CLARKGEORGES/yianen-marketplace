import { ForbiddenException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import type { User } from '@yianen/database';
import type { Identifier } from '@yianen/validation';
import { ulid } from 'ulid';
import { AuditService } from '../audit/audit.service';
import { API_ENV, type ApiEnv } from '../config/env';
import { PrismaService } from '../infra/prisma.service';
import { PermissionsService } from '../access/permissions.service';
import type { ClientInfo } from '../security/client-info';
import { PasswordService } from '../security/password.service';
import { OtpService } from './otp.service';
import { SessionService, type IssuedTokens } from './session.service';

export interface PublicUser {
  publicId: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null;
  emailVerified: boolean; phoneVerified: boolean; roles: string[]; permissions: string[]; sellerIds: string[];
}

const invalidCredentials = () => new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Identifiant ou mot de passe incorrect' });
const invalidCode = () => new UnprocessableEntityException({ code: 'OTP_INVALID', message: 'Code incorrect ou expiré' });

const whereIdentifier = (id: Identifier) => (id.kind === 'email' ? { email: id.value } : { phoneE164: id.value });

@Injectable()
export class AuthService {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly perms: PermissionsService,
  ) {}

  /**
   * Inscription. Réponse identique que le compte existe ou non (pas d'énumération) ;
   * si l'identifiant est déjà pris, aucun compte n'est créé et aucun code n'est envoyé.
   */
  async register(input: { firstName: string; lastName: string; email?: string; phone?: string; password: string }, client: ClientInfo): Promise<void> {
    const exists = await this.prisma.client.user.findFirst({
      where: { OR: [...(input.email ? [{ email: input.email }] : []), ...(input.phone ? [{ phoneE164: input.phone }] : [])] },
    });
    if (exists) {
      await this.audit.log({ action: 'auth.register_duplicate', resourceType: 'user', resourceId: exists.publicId, client });
      await this.passwords.dummyVerify(input.password);
      return;
    }
    const role = await this.prisma.client.role.findUniqueOrThrow({ where: { code: 'CUSTOMER' } });
    const user = await this.prisma.client.user.create({
      data: {
        publicId: ulid(), firstName: input.firstName, lastName: input.lastName, email: input.email ?? null, phoneE164: input.phone ?? null,
        passwordHash: await this.passwords.hash(input.password), userRoles: { create: { roleId: role.id } },
      },
    });
    await this.audit.log({ action: 'auth.register', resourceType: 'user', resourceId: user.publicId, actorId: user.id, client });
    // Le téléphone est privilégié (SMS) ; sinon l'e-mail
    if (input.phone) await this.otp.issue(input.phone, 'sms', 'VERIFY_PHONE', user.id);
    else await this.otp.issue(input.email!, 'email', 'VERIFY_EMAIL', user.id);
  }

  /** Demande de code : réponse identique que le compte existe ou non. */
  async requestCode(id: Identifier, purpose: 'VERIFY' | 'PASSWORD_RESET', client: ClientInfo): Promise<void> {
    const user = await this.prisma.client.user.findFirst({ where: { ...whereIdentifier(id), deletedAt: null } });
    if (!user || user.status === 'DISABLED') return;
    const channel = id.kind === 'email' ? 'email' : 'sms';
    if (purpose === 'VERIFY') {
      const already = id.kind === 'email' ? user.emailVerifiedAt : user.phoneVerifiedAt;
      if (already) return;
      await this.otp.issue(id.value, channel, id.kind === 'email' ? 'VERIFY_EMAIL' : 'VERIFY_PHONE', user.id);
    } else {
      await this.otp.issue(id.value, channel, 'PASSWORD_RESET', user.id);
      await this.audit.log({ action: 'auth.password_reset_requested', resourceType: 'user', resourceId: user.publicId, actorId: user.id, client });
    }
  }

  async verifyIdentifier(id: Identifier, code: string, client: ClientInfo): Promise<void> {
    const ok = await this.otp.consume(id.value, id.kind === 'email' ? 'VERIFY_EMAIL' : 'VERIFY_PHONE', code);
    if (!ok) throw invalidCode();
    const user = await this.prisma.client.user.findFirst({ where: whereIdentifier(id) });
    if (!user) throw invalidCode();
    await this.prisma.client.user.update({
      where: { id: user.id }, data: id.kind === 'email' ? { emailVerifiedAt: new Date() } : { phoneVerifiedAt: new Date() },
    });
    await this.audit.log({ action: `auth.${id.kind}_verified`, resourceType: 'user', resourceId: user.publicId, actorId: user.id, client });
  }

  async login(id: Identifier, password: string, client: ClientInfo): Promise<{ tokens: IssuedTokens; user: PublicUser }> {
    const user = await this.prisma.client.user.findFirst({ where: { ...whereIdentifier(id), deletedAt: null } });
    if (!user || !user.passwordHash) {
      await this.passwords.dummyVerify(password);
      throw invalidCredentials();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.audit.log({ action: 'auth.login_while_locked', resourceType: 'user', resourceId: user.publicId, actorId: user.id, client });
      throw new HttpException({ code: 'ACCOUNT_LOCKED', message: 'Compte temporairement verrouillé après plusieurs échecs. Réessayez plus tard ou réinitialisez votre mot de passe.' }, HttpStatus.LOCKED);
    }
    if (!(await this.passwords.verify(user.passwordHash, password))) {
      const failures = user.failedLoginCount + 1;
      const lock = failures >= this.env.LOGIN_MAX_FAILURES;
      await this.prisma.client.user.update({
        where: { id: user.id },
        data: lock ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + this.env.LOCKOUT_MINUTES * 60_000) } : { failedLoginCount: failures },
      });
      await this.audit.log({ action: lock ? 'auth.account_locked' : 'auth.login_failed', resourceType: 'user', resourceId: user.publicId, actorId: user.id, client });
      throw invalidCredentials();
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException({ code: 'ACCOUNT_DISABLED', message: 'Ce compte est désactivé. Contactez le support.' });
    const verified = id.kind === 'email' ? user.emailVerifiedAt : user.phoneVerifiedAt;
    if (!verified) throw new ForbiddenException({ code: 'ACCOUNT_NOT_VERIFIED', message: 'Confirmez d’abord votre compte avec le code reçu.' });

    await this.prisma.client.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
    const tokens = await this.sessions.create(user, client);
    await this.audit.log({ action: 'auth.login', resourceType: 'session', resourceId: tokens.sessionPublicId, actorId: user.id, client });
    return { tokens, user: await this.publicUser(user) };
  }

  async resetPassword(id: Identifier, code: string, newPassword: string, client: ClientInfo): Promise<void> {
    if (!(await this.otp.consume(id.value, 'PASSWORD_RESET', code))) throw invalidCode();
    const user = await this.prisma.client.user.findFirst({ where: whereIdentifier(id) });
    if (!user) throw invalidCode();
    await this.prisma.client.user.update({
      where: { id: user.id },
      // Le code reçu prouve la possession de l'identifiant : il vaut vérification
      data: {
        passwordHash: await this.passwords.hash(newPassword), failedLoginCount: 0, lockedUntil: null,
        ...(id.kind === 'email' ? { emailVerifiedAt: user.emailVerifiedAt ?? new Date() } : { phoneVerifiedAt: user.phoneVerifiedAt ?? new Date() }),
      },
    });
    const revoked = await this.sessions.revokeAllForUser(user.id);
    await this.audit.log({ action: 'auth.password_reset', resourceType: 'user', resourceId: user.publicId, actorId: user.id, after: { sessionsRevoked: revoked }, client });
  }

  async changePassword(userId: bigint, sessionId: bigint, current: string, next: string, client: ClientInfo): Promise<void> {
    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.passwordHash || !(await this.passwords.verify(user.passwordHash, current))) {
      throw new UnprocessableEntityException({ code: 'INVALID_CURRENT_PASSWORD', message: 'Mot de passe actuel incorrect' });
    }
    await this.prisma.client.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(next) } });
    const revoked = await this.sessions.revokeAllForUser(userId, sessionId);
    await this.audit.log({ action: 'auth.password_changed', resourceType: 'user', resourceId: user.publicId, actorId: userId, after: { otherSessionsRevoked: revoked }, client });
  }

  async publicUser(user: User): Promise<PublicUser> {
    const access = await this.perms.forUser(user.id);
    return {
      publicId: user.publicId, firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phoneE164,
      emailVerified: !!user.emailVerifiedAt, phoneVerified: !!user.phoneVerifiedAt,
      roles: access.roles.map((r) => r.split('@')[0]!), permissions: access.platform, sellerIds: Object.keys(access.sellers),
    };
  }
}
