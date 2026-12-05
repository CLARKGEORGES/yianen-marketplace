import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AccessService } from '../access/access.service';
import { AdminAccessController } from '../access/admin-access.controller';
import { PermissionsService } from '../access/permissions.service';
import { AuditService } from '../audit/audit.service';
import { API_ENV, type ApiEnv } from '../config/env';
import { MeController } from '../me/me.controller';
import { PasswordService } from '../security/password.service';
import { RateLimitGuard, RateLimitService } from '../security/rate-limit';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { DisabledOtpSender, LogOtpSender, OtpSender, OtpService } from './otp.service';
import { SessionService } from './session.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => ({
        secret: env.JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256', issuer: 'yianen-api', audience: 'yianen' },
        verifyOptions: { algorithms: ['HS256'], issuer: 'yianen-api', audience: 'yianen' },
      }),
    }),
  ],
  controllers: [AuthController, MeController, AdminAccessController],
  providers: [
    AuthService, SessionService, OtpService, PasswordService, PermissionsService, AccessService, AuditService, RateLimitService,
    { provide: OtpSender, inject: [API_ENV], useFactory: (env: ApiEnv) => (env.OTP_DELIVERY === 'log' ? new LogOtpSender() : new DisabledOtpSender()) },
    // Ordre : limitation de débit, puis authentification + permissions
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AccessService, AuditService, PermissionsService, SessionService, OtpSender],
})
export class AuthModule {}
