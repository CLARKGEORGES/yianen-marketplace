import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../access/decorators';
import { HealthService, type ReadinessReport } from './health.service';
import { LiveResponseDto, ReadinessReportDto } from './health.dto';

@ApiTags('Santé')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @ApiOperation({ operationId: 'healthLive', summary: 'Vivacité du processus' })
  @ApiOkResponse({ description: 'Le processus répond', type: LiveResponseDto })
  live(): LiveResponseDto {
    return { status: 'ok' as const };
  }

  @Get('ready')
  @ApiOperation({ operationId: 'healthReady', summary: 'Disponibilité des dépendances' })
  @ApiOkResponse({ description: 'MySQL, Redis et Meilisearch joignables', type: ReadinessReportDto })
  @ApiServiceUnavailableResponse({ description: 'Au moins une dépendance est indisponible', type: ReadinessReportDto })
  async ready(@Res({ passthrough: true }) res: Response): Promise<ReadinessReport> {
    const report = await this.health.readiness();
    res.status(report.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return report;
  }
}
