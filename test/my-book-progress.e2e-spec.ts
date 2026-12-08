import { INestApplication } from '@nestjs/common';
import { MyBookStatus } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createE2eApp, signup } from './support/e2e-app';

interface MyBookBody {
  id: number;
  status: MyBookStatus;
  currentPage: number;
  lastReadAt: string | null;
  startedAt: string | null;
}

interface ReadingLogInput {
  startPage: number;
  endPage: number;
  date: string;
}

// 단위 테스트의 mock Prisma로는 확인할 수 없는 것들:
// - 소유권 조건이 실제 쿼리에서 남의 서재 항목·독서 기록을 걸러 404가 되는지
// - 독서 기록 생성·수정·삭제가 같은 트랜잭션에서 MyBook의 진행률을 다시 맞추는지
// 책 담기는 외부 API(Kakao)를 타므로 Book/MyBook은 Prisma로 직접 만든다.
describe('MyBook 소유권과 진행률 동기화 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const stamp = Date.now();
  const isbn = `7${String(stamp).slice(-12)}`;

  let ownerCookie: string;
  let otherCookie: string;
  let ownerId: number;
  let bookId: number;

  beforeAll(async () => {
    ({ app, prisma } = await createE2eApp());

    const owner = await signup(
      app,
      prisma,
      `e2e-progress-owner-${stamp}@example.com`,
    );
    const other = await signup(
      app,
      prisma,
      `e2e-progress-other-${stamp}@example.com`,
    );
    ownerCookie = owner.cookie;
    otherCookie = other.cookie;
    ownerId = owner.userId;

    bookId = (
      await prisma.book.create({
        data: { isbn, title: `e2e 진행률 ${isbn}`, totalPage: 300 },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  async function createMyBook(): Promise<number> {
    await prisma.myBook.deleteMany({ where: { userId: ownerId, bookId } });
    const myBook = await prisma.myBook.create({
      data: { userId: ownerId, bookId },
    });
    return myBook.id;
  }

  function server() {
    return request(app.getHttpServer());
  }

  async function getMyBook(myBookId: number): Promise<MyBookBody> {
    const res = await server()
      .get(`/api/my-book/${myBookId}`)
      .set('Cookie', ownerCookie)
      .expect(200);
    return (res.body as { data: MyBookBody }).data;
  }

  function createLog(
    myBookId: number,
    { startPage, endPage, date }: ReadingLogInput,
    cookie = ownerCookie,
  ) {
    return server()
      .post('/api/reading-log')
      .set('Cookie', cookie)
      .send({
        myBookId,
        startPage,
        endPage,
        startTime: `${date}T10:00:00.000Z`,
        endTime: `${date}T11:00:00.000Z`,
        date,
      });
  }

  async function createLogId(myBookId: number, input: ReadingLogInput) {
    const res = await createLog(myBookId, input).expect(201);
    return (res.body as { data: { id: number } }).data.id;
  }

  describe('소유권: 남의 리소스는 존재 여부와 상관없이 404', () => {
    let myBookId: number;
    let readingLogId: number;

    beforeAll(async () => {
      myBookId = await createMyBook();
      readingLogId = await createLogId(myBookId, {
        startPage: 1,
        endPage: 30,
        date: '2026-11-01',
      });
    });

    it('남의 서재 항목 조회·수정·삭제는 404', async () => {
      await server()
        .get(`/api/my-book/${myBookId}`)
        .set('Cookie', otherCookie)
        .expect(404);
      await server()
        .patch(`/api/my-book/${myBookId}`)
        .set('Cookie', otherCookie)
        .send({ rating: 5 })
        .expect(404);
      await server()
        .delete(`/api/my-book/${myBookId}`)
        .set('Cookie', otherCookie)
        .expect(404);

      // 404 응답 사이에 실제로 바뀐 것이 없어야 한다.
      const myBook = await prisma.myBook.findUniqueOrThrow({
        where: { id: myBookId },
      });
      expect(myBook.rating).toBe(0);
    });

    it('남의 서재 항목에 독서 기록을 만들면 404이고 기록이 생기지 않는다', async () => {
      await createLog(
        myBookId,
        { startPage: 30, endPage: 60, date: '2026-11-02' },
        otherCookie,
      ).expect(404);

      expect(await prisma.readingLog.count({ where: { myBookId } })).toBe(1);
    });

    it('남의 독서 기록 조회·수정·삭제는 404', async () => {
      await server()
        .get(`/api/reading-log/${readingLogId}`)
        .set('Cookie', otherCookie)
        .expect(404);
      await server()
        .patch(`/api/reading-log/${readingLogId}`)
        .set('Cookie', otherCookie)
        .send({ endPage: 50 })
        .expect(404);
      await server()
        .delete(`/api/reading-log/${readingLogId}`)
        .set('Cookie', otherCookie)
        .expect(404);

      const log = await prisma.readingLog.findUniqueOrThrow({
        where: { id: readingLogId },
      });
      expect(log.endPage).toBe(30);
    });
  });

  describe('진행률: 독서 기록이 바뀌면 MyBook을 가장 최근 기록 기준으로 다시 맞춘다', () => {
    let myBookId: number;
    let olderLogId: number;
    let latestLogId: number;

    beforeAll(async () => {
      myBookId = await createMyBook();
    });

    it('첫 기록을 만들면 읽고 싶은 책이 읽는 중으로 바뀌고 currentPage가 endPage가 된다', async () => {
      const before = await getMyBook(myBookId);
      expect(before.status).toBe(MyBookStatus.WANT_TO_READ);
      expect(before.currentPage).toBe(0);

      olderLogId = await createLogId(myBookId, {
        startPage: 1,
        endPage: 40,
        date: '2026-11-10',
      });

      const after = await getMyBook(myBookId);
      expect(after.status).toBe(MyBookStatus.CURRENTLY_READING);
      expect(after.startedAt).not.toBeNull();
      expect(after.currentPage).toBe(40);
    });

    it('더 최근 날짜의 기록을 만들면 그 기록의 endPage가 된다', async () => {
      latestLogId = await createLogId(myBookId, {
        startPage: 40,
        endPage: 90,
        date: '2026-11-12',
      });

      const myBook = await getMyBook(myBookId);
      expect(myBook.currentPage).toBe(90);
      expect(myBook.lastReadAt).toBe('2026-11-12T11:00:00.000Z');
    });

    it('예전 기록을 고쳐도 currentPage는 가장 최근 기록을 따른다', async () => {
      await server()
        .patch(`/api/reading-log/${olderLogId}`)
        .set('Cookie', ownerCookie)
        .send({ endPage: 60 })
        .expect(200);

      expect((await getMyBook(myBookId)).currentPage).toBe(90);
    });

    it('가장 최근 기록을 고치면 currentPage도 따라 바뀐다', async () => {
      await server()
        .patch(`/api/reading-log/${latestLogId}`)
        .set('Cookie', ownerCookie)
        .send({ endPage: 120 })
        .expect(200);

      expect((await getMyBook(myBookId)).currentPage).toBe(120);
    });

    it('가장 최근 기록을 지우면 그 이전 기록으로 되돌아간다', async () => {
      await server()
        .delete(`/api/reading-log/${latestLogId}`)
        .set('Cookie', ownerCookie)
        .expect(200);

      const myBook = await getMyBook(myBookId);
      expect(myBook.currentPage).toBe(60);
      expect(myBook.lastReadAt).toBe('2026-11-10T11:00:00.000Z');
    });

    it('기록을 모두 지우면 currentPage는 0, lastReadAt은 null이 되고 상태는 그대로다', async () => {
      await server()
        .delete(`/api/reading-log/${olderLogId}`)
        .set('Cookie', ownerCookie)
        .expect(200);

      const myBook = await getMyBook(myBookId);
      expect(myBook.currentPage).toBe(0);
      expect(myBook.lastReadAt).toBeNull();
      // startReadingIfWantToRead는 생성에서만 돌고, 되돌리는 로직은 없다.
      expect(myBook.status).toBe(MyBookStatus.CURRENTLY_READING);
    });
  });
});
