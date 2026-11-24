# 📚 book-habit-nest

독서 습관을 기록하는 **개인 중심** 백엔드 API 서버입니다. 카카오에서 책을 검색해 내 서재에 담고, 독서 세션과 인용구, 책 한 권 단위의 비공개 노트를 남기고, 연/월 단위 독서 목표를 관리합니다. 공개 리뷰, 피드, 좋아요, 댓글은 없습니다.

[NestJS](https://docs.nestjs.com) + TypeScript + [Prisma](https://www.prisma.io) + MySQL로 구성되어 있습니다.

## 목차

- [주요 기능](#주요-기능)
- [기술 스택](#기술-스택)
- [아키텍처](#아키텍처)
- [도메인 모델](#도메인-모델)
- [시작하기](#시작하기)
- [스크립트](#스크립트)
- [API 문서](#api-문서)
- [프로젝트 구조](#프로젝트-구조)
- [설계 노트](#설계-노트)

## 주요 기능

- **인증**: 이메일/비밀번호 로그인 + 카카오 소셜 로그인. JWT access/refresh 토큰을 httpOnly 쿠키로 발급
- **책 검색/등록**: 카카오 검색으로 책을 찾고, 서재에 담을 때 ISBN-13 기준으로 `Book`을 만들어 저장. 페이지 수와 상품 링크는 YES24에서 보충
- **내 서재(MyBook)**: 읽고 싶어요 → 읽는 중 → 다 읽음 상태 전이, 평점, 진행 페이지. 책마다 총 페이지 수를 직접 보정할 수 있음
- **독서 기록(ReadingLog)**: 세션별 시작/종료 시각·페이지를 기록하면 읽은 시간이 자동 계산되고, 서재의 현재 페이지가 최신 기록 기준으로 동기화됨
- **인용구(Quote)**: 책에 문장을 저장. 어느 독서 기록에서 나왔는지는 선택
- **독서 노트(BookNote)**: 한 문장 정리, 본깨적, KWL, 3-2-1, 자유 템플릿으로 책 한 권을 되돌아보는 비공개 노트
- **태그**: 초성 검색을 지원하는 태그 자동완성 (예: "자기계발" → "ㅈㄱㄱㅂ"), 같은 책에 다른 사용자가 붙인 태그 추천
- **독서 목표(ReadingGoal)**: 연간/월간 단위로 권수·페이지·독서 시간 목표 설정
- **헬스체크**: `/health`에서 DB 연결 상태 확인

## 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| 프레임워크 | NestJS 11, TypeScript |
| DB / ORM | MySQL, Prisma 6.12.0 (정확히 고정) |
| 인증 | Passport (JWT), Kakao OAuth, bcrypt |
| 외부 API | Kakao 도서 검색, YES24 Open API |
| 검증 | class-validator, class-transformer, Joi(환경변수) |
| 문서화 | Swagger (`@nestjs/swagger`) |
| 보안 | Helmet, `@nestjs/throttler` (rate limiting) |
| 테스트 | Jest, Supertest |
| 인프라 | Docker Compose (MySQL) |

## 아키텍처

- 모든 컨트롤러 응답은 인터셉터를 통해 `{ success, statusCode, message, data }` 형태로 통일되고, 예외도 동일한 형태로 정규화됩니다.
- 요청은 미들웨어 단계에서 `request.id`(UUID)를 부여받아 `X-Request-Id` 헤더로 응답되며, 접근 로그와 5xx 에러 스택트레이스에 함께 남아 장애 추적에 사용됩니다.
- 인증은 Bearer 토큰이 아닌 **httpOnly 쿠키 기반** access/refresh 토큰 쌍을 사용합니다. 로그인이 필요한 엔드포인트는 `AccessTokenGuard`를 메서드 단위로 붙입니다.
- 리소스 소유권 검증은 두 가지 패턴으로 나뉩니다.
  - `userId` 컬럼이 직접 있는 모델(`MyBook`, `ReadingGoal`): `update`/`delete`의 `where`에 `userId`를 함께 걸어 한 번의 쿼리로 존재+소유권을 검증
  - 관계로만 연결된 모델(`ReadingLog`, `Quote`, `MyBookTag`, `BookNote`): 먼저 `MyBook`을 통해 소유권을 확인한 뒤 별도로 mutate하는 2단계 방식
- 외부 책 메타데이터는 제공자(카카오, YES24)가 같은 모양(`HttpService` + `ConfigService` + `catchError`)으로 구현되어 있고, 필드별로 어느 출처를 쓸지는 `book-merge-policy.ts` 한 곳의 표가 정합니다.

## 도메인 모델

`Book`(ISBN 기준 책 정보)을 유저가 `MyBook`으로 등록하면, 그 아래로 독서 기록·인용구·노트·태그가 붙는 구조입니다.

```mermaid
erDiagram
    USER ||--o{ MYBOOK : "소유"
    USER ||--o{ READING_GOAL : "설정"
    BOOK ||--o{ MYBOOK : "등록됨"
    MYBOOK ||--o{ READING_LOG : "기록"
    MYBOOK ||--o{ QUOTE : "저장"
    MYBOOK ||--o| BOOK_NOTE : "작성 (0..1)"
    MYBOOK ||--o{ MYBOOK_TAG : "부착"
    TAG ||--o{ MYBOOK_TAG : "부착됨"
    READING_LOG |o--o{ QUOTE : "출처 (선택)"
    BOOK_NOTE ||--o{ BOOK_NOTE_SECTION : "섹션"

    USER {
        int id PK
        string email "연락처, 소셜 계정은 null 가능"
        string name
        Provider provider "LOCAL / KAKAO"
        string providerId "소셜 계정의 신원, LOCAL이면 null"
    }
    BOOK {
        int id PK
        string isbn UK "ISBN-13"
        string title
        int totalPage "YES24, 없으면 null"
        string url "YES24 상품 링크"
    }
    MYBOOK {
        int id PK
        int userId FK
        int bookId FK
        MyBookStatus status "WANT_TO_READ / CURRENTLY_READING / READ"
        int currentPage
        int totalPage "사용자 입력, null이면 Book 값"
        int rating
    }
    READING_LOG {
        int id PK
        int myBookId FK
        date date
        int startPage
        int endPage
        int readingMinutes "startTime~endTime로 서버가 계산"
        string memo
    }
    QUOTE {
        int id PK
        int myBookId FK
        int readingLogId FK "선택, 기록 삭제 시 null"
        int page
        string content
    }
    BOOK_NOTE {
        int id PK
        int myBookId FK "unique (1:0..1)"
        BookNoteTemplate template
    }
    BOOK_NOTE_SECTION {
        int id PK
        int bookNoteId FK
        string key "템플릿이 정한 섹션 키"
        string content
    }
    TAG {
        int id PK
        string value UK
        string chosung "초성 검색용, 예: ㅈㄱㄱㅂ"
    }
    MYBOOK_TAG {
        int id PK
        int myBookId FK
        int tagId FK
    }
    READING_GOAL {
        int id PK
        int userId FK
        int year
        int month "null이면 연간 목표"
        ReadingGoalMetric metric "BOOK_COUNT / PAGE_COUNT / MINUTES"
        int targetValue
    }
```

전체 스키마는 [prisma/schema.prisma](prisma/schema.prisma)에서 확인할 수 있습니다.

## 시작하기

### 1. 의존성 설치

```bash
npm install
```

`postinstall`에서 `prisma generate`가 자동 실행됩니다.

### 2. 환경 변수 설정

```bash
cp .env.example .env
```

다음 값은 필수이며 부팅 시 Joi 스키마로 검증됩니다.

- `DATABASE_URL`
- `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN`
- `CORS_ORIGINS`
- `FRONTEND_URL` (OAuth가 끝난 뒤 브라우저를 돌려보낼 프론트 주소)
- `KAKAO_CLIENT_ID`, `KAKAO_CALLBACK_URL` (카카오 콘솔에 등록한 백엔드 콜백 URL)

`KAKAO_REST_API`, `YES24_API_KEY`, `KAKAO_CLIENT_SECRET`은 선택값입니다. 비워도 서버는 뜹니다. 다만 `KAKAO_REST_API`가 없으면 책 검색이 실패하고, `YES24_API_KEY`가 없으면 경고만 남기고 총 페이지 수와 상품 링크가 채워지지 않습니다.

### 3. 로컬 MySQL 실행

```bash
docker compose up -d mysql
```

### 4. 마이그레이션 적용

```bash
npm run prisma:migrate
```

### 5. 서버 실행

```bash
npm run start:dev
```

기본적으로 `http://localhost:3000`에서 실행되며, 모든 API는 `/api` 프리픽스를 가집니다.

## 스크립트

```bash
npm run start:dev      # 개발 서버 (watch mode)
npm run build           # dist/로 빌드
npm run lint             # eslint --fix
npm run format           # prettier --write

npm run test              # 단위 테스트
npm run test:cov          # 커버리지 리포트
npm run test:e2e          # e2e 테스트 (로컬 MySQL 필요, 마이그레이션 적용 상태여야 함)

npm run prisma:generate   # Prisma Client 재생성
npm run prisma:migrate    # 마이그레이션 생성/적용
npm run prisma:studio     # Prisma Studio GUI
```

## API 문서

서버 실행 후 `http://localhost:3000/api`에서 Swagger 문서를 확인할 수 있습니다.

## 프로젝트 구조

```
src/
 ├─ auth/            # 로그인/회원가입/카카오 OAuth, 가드
 ├─ user/            # 내 계정 조회·수정·삭제 (본인만)
 ├─ books/           # 책 검색·상세, 카카오/YES24 provider, 필드별 병합 정책
 ├─ my-book/         # 내 서재 (상태 전이 포함)
 ├─ reading-log/     # 독서 기록, 진행 페이지 동기화
 ├─ quote/           # 인용구
 ├─ book-note/       # 책 한 권 단위 비공개 노트, 기록법 템플릿
 ├─ tag/ my-book-tag/ # 태그 (초성 검색)
 ├─ public-tag/      # 같은 책에 붙은 태그 추천 (입력 보조)
 ├─ reading-goal/    # 연간/월간 독서 목표
 ├─ health/          # 헬스체크
 ├─ common/          # 응답 래퍼, 페이지네이션, Prisma 에러 헬퍼 등 공통 유틸
 ├─ config/          # 환경 변수 검증 스키마
 └─ prisma/          # PrismaService (전역 모듈)
```

## 설계 노트

- **개인 중심 제품입니다.** 공개 리뷰·피드·좋아요·댓글은 2026-10-22에 제거했습니다. 새 필드나 기능은 "어느 화면이 쓰는가"가 먼저 있어야 추가합니다.
- **`ReadingLog.date`는 시각이 아닌 "날짜"**입니다. 새벽 시간대 세션도 사용자가 지정한 날짜에 귀속되도록 `startTime`에서 파생하지 않고, `'YYYY-MM-DD'` 문자열을 UTC 자정으로 변환해 저장합니다.
- **읽은 시간(`readingMinutes`)은 항상 서버가 계산**합니다. 클라이언트가 직접 입력하면 시각 데이터와 모순될 수 있습니다.
- **감상 필드는 자유 텍스트(`memo`)로 통합**했습니다. 감정을 enum으로 분류하던 `ReadingMood`는 값이 12개까지 늘어나며 입력 마찰만 키우고 집계에 쓰이지 않아 제거했습니다.
- **총 페이지 수는 사용자가 보정할 수 있습니다.** 오래된 책은 어느 API에도 쪽수가 없고, 전자책은 같은 ISBN이라도 쪽수가 다릅니다. 그래서 `MyBook.totalPage`가 있으면 그 값을, 없으면 `Book.totalPage`를 씁니다.
- **YES24가 채우는 건 페이지 수와 상품 링크뿐**입니다. YES24와 확인한 저장 허용 범위이며, 링크는 출처 표기 의무라 클라이언트가 화면에 보여야 합니다.
- **책은 서재에 담을 때만 `Book`으로 저장**합니다. 검색과 상세 조회(GET)는 DB를 쓰지 않습니다.
- **소셜 계정의 신원은 `(provider, providerId)`이고 이메일은 연락처일 뿐**입니다. 카카오는 실제 이메일을 주지 않아 `email`이 `null`일 수 있습니다. 소셜 계정도 연락처 이메일은 바꿀 수 있지만 비밀번호는 설정할 수 없습니다(로컬 로그인 경로가 열리기 때문).
- **Prisma 관계 필터에서 `undefined`는 조용히 무시**됩니다. `userId`가 `undefined`이면 "내 것만" 필터가 "전체 허용"이 되므로, 로그인한 엔드포인트만 `userId`를 필터에 넣고 익명 경로에는 owner 분기를 아예 두지 않습니다.
- 더 자세한 규칙과 이유는 [CLAUDE.md](CLAUDE.md)에 있습니다.
