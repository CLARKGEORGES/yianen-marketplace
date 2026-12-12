import { Global, Module } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env';
import { ClamdScanner, DocumentScanner, NoopScanner } from '../storage/scanner';
import { StorageController } from '../storage/storage.controller';
import { StorageService } from '../storage/storage.service';
import { OutboxService } from './outbox.service';
import { SettingsService } from './settings.service';

@Global()
@Module({
  controllers: [StorageController],
  providers: [
    StorageService, OutboxService, SettingsService,
    { provide: DocumentScanner, inject: [API_ENV], useFactory: (env: ApiEnv) => (env.CLAMAV_HOST ? new ClamdScanner(env.CLAMAV_HOST, env.CLAMAV_PORT) : new NoopScanner()) },
  ],
  exports: [StorageService, OutboxService, SettingsService, DocumentScanner],
})
export class PlatformModule {}
