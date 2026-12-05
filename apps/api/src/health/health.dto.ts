import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LiveResponseDto {
  @ApiProperty({ enum: ['ok'] }) status: 'ok';
}

export class CheckResultDto {
  @ApiProperty({ enum: ['up', 'down'] }) status: 'up' | 'down';
  @ApiProperty() latencyMs: number;
  @ApiPropertyOptional() error?: string;
}

export class ReadinessChecksDto {
  @ApiProperty({ type: CheckResultDto }) mysql: CheckResultDto;
  @ApiProperty({ type: CheckResultDto }) redis: CheckResultDto;
  @ApiProperty({ type: CheckResultDto }) meilisearch: CheckResultDto;
}

export class ReadinessReportDto {
  @ApiProperty({ enum: ['ok', 'degraded'] }) status: 'ok' | 'degraded';
  @ApiProperty({ type: ReadinessChecksDto }) checks: ReadinessChecksDto;
}
