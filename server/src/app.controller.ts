import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@chathub/shared';

@Controller('health')
export class AppController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'chathub-server',
      timestamp: new Date().toISOString(),
    };
  }
}
