import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

interface GoalBody {
  id: number;
  year: number;
  month: number | null;
  metric: string;
  targetValue: number;
}

// 연간 목표를 month NULL로 저장하던 때는 MySQL 유니크 인덱스가 NULL끼리 같은 값으로
// 보지 않아, 같은 연도·지표의 연간 목표가 409 없이 몇 개든 들어갔다. 유니크 제약은
// mock Prisma로는 확인할 수 없으므로 실제 DB로 확인한다.
describe('ReadingGoal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let cookie: string;

  const email = `e2e-goal-${Date.now()}@example.com`;
  const yearly = { year: 2026, metric: 'BOOK_COUNT', targetValue: 12 };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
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

    prisma = moduleFixture.get(PrismaService);

    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email, password: 'password1234', name: 'e2e 목표' })
      .expect(201);
    const setCookie = res.get('Set-Cookie') as unknown as string[];
    const access = setCookie.find((c) => c.startsWith('access_token='));
    if (!access) throw new Error('access_token 쿠키가 없습니다.');
    cookie = access.split(';')[0];
  });

  afterAll(async () => {
    // ReadingGoal은 User 삭제 시 cascade로 함께 지워진다.
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  });

  it('연간 목표(month 생략)를 만들면 응답의 month는 null이다', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/reading-goal')
      .set('Cookie', cookie)
      .send(yearly)
      .expect(201);

    expect((res.body as { data: GoalBody }).data.month).toBeNull();
  });

  it('같은 연도·지표의 연간 목표를 다시 만들면 409다', async () => {
    await request(app.getHttpServer())
      .post('/api/reading-goal')
      .set('Cookie', cookie)
      .send(yearly)
      .expect(409);

    const rows = await prisma.readingGoal.count({
      where: { user: { email }, year: 2026, metric: 'BOOK_COUNT' },
    });
    expect(rows).toBe(1);
  });

  it('같은 연도·지표라도 월간 목표는 따로 만들 수 있고, 목록에서 연간이 먼저 온다', async () => {
    await request(app.getHttpServer())
      .post('/api/reading-goal')
      .set('Cookie', cookie)
      .send({ ...yearly, month: 3, targetValue: 1 })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get('/api/reading-goal?year=2026')
      .set('Cookie', cookie)
      .expect(200);

    const months = (res.body as { data: GoalBody[] }).data.map((g) => g.month);
    expect(months).toEqual([null, 3]);
  });
});
