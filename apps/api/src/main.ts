import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { validationPipe } from './common/common.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(validationPipe);
  app.enableShutdownHooks();
  // The web app proxies /api to this server, so browsers only ever talk to one origin.
  await app.listen(process.env.PORT ?? 4000);
}
await bootstrap();
