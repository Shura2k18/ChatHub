import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  const port = configService.get<number>('PORT', 4000);
  const clientUrl = configService.get<string>('CLIENT_URL', 'http://localhost:5173');

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.enableCors({
    origin: clientUrl,
    credentials: true,
  });

  await app.listen(port);
  console.log(`ChatHub v2 server running on http://localhost:${port}/api`);
}

bootstrap();
