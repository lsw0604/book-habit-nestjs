import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';

/** main.ts와 같은 쿠키·검증 파이프·`api` 접두어로 앱을 띄운다. */
export async function createE2eApp(): Promise<{
  app: INestApplication<App>;
  prisma: PrismaService;
}> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.setGlobalPrefix('api');
  await app.init();

  return { app, prisma: moduleFixture.get(PrismaService) };
}

/**
 * 가입하고 access_token 쿠키(`access_token=...`)와 유저 id를 돌려준다.
 * 가입은 분당 5회로 제한되므로(AUTH_THROTTLE) 한 테스트 파일에서 5명을 넘기지 않는다.
 */
export async function signup(
  app: INestApplication<App>,
  prisma: PrismaService,
  email: string,
): Promise<{ cookie: string; userId: number }> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/signup')
    .send({ email, password: 'password1234', name: 'e2e' })
    .expect(201);
  const setCookie = res.get('Set-Cookie') ?? [];
  const access = setCookie.find((c) => c.startsWith('access_token='));
  if (!access) throw new Error('access_token 쿠키가 없습니다.');
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { cookie: access.split(';')[0], userId: user.id };
}
