import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';
import { SearchService } from './search.service';

@Global()
@Module({ providers: [PrismaService, RedisService, SearchService], exports: [PrismaService, RedisService, SearchService] })
export class InfraModule {}
