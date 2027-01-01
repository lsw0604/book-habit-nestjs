# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

NestJS (TypeScript) + Prisma + MySQL backend for a book-reading-habit app. Book metadata comes from Kakao (search + lookup), with page counts and the product link from YES24. Users track their copies (`MyBook`), reading sessions (`ReadingLog`), a private book-level note per book (`BookNote`), tags, and reading goals. The product is **personal-first**: there are no public reviews, feeds, likes or comments.

## Commands

```bash
# install dependencies (also runs `prisma generate` via postinstall)
npm install

# local MySQL (docker-compose maps host port 3306 -> container 3306)
docker compose up -d mysql

# run
npm run start          # single run
npm run start:dev      # watch mode (use this during development)
npm run start:prod     # run compiled dist/main.js

# build
npm run build           # nest build -> dist/

# lint / format
npm run lint             # eslint --fix over src, apps, libs, test
npm run format           # prettier --write over src and test

# tests
npm run test              # unit tests (jest, rootDir: src, pattern *.spec.ts)
npm run test:watch
npm run test:cov          # coverage report -> coverage/
npm run test:debug        # jest --inspect-brk, runInBand
npm run test:e2e          # e2e tests via test/jest-e2e.json (rootDir: test, pattern *.e2e-spec.ts)

# run a single test file
npx jest path/to/file.spec.ts
npx jest -t "test name pattern"

# prisma
npm run prisma:generate   # regenerate client after schema.prisma changes
npm run prisma:migrate    # create + apply a dev migration (prompts for a name)
npm run prisma:studio     # open Prisma Studio GUI
```

## Architecture

- **Bootstrap** ([src/main.ts](src/main.ts)): global `api` prefix, `helmet()`, the request-logging middleware, `cookie-parser`, and a global `ValidationPipe` (`whitelist`, `transform`, `forbidNonWhitelisted`). Swagger is served at `/api`; its `DocumentBuilder` config lives in [src/swagger.ts](src/swagger.ts), not inline in `main.ts`, so a script that only dumps the spec can import the same config (two builders would silently drift on `servers`/`securitySchemes`). `PORT` defaults to 3000. `app.enableShutdownHooks()` is what makes `PrismaService.onModuleDestroy` (`$disconnect`) run on SIGTERM/SIGINT.
- **Root module** ([src/app.module.ts](src/app.module.ts)): register new feature modules here.
  - `ConfigModule` validates env with Joi ([src/config/env-validation.schema.ts](src/config/env-validation.schema.ts)) and fails fast at boot. Required: `DATABASE_URL`, `JWT_*_SECRET`/`JWT_*_EXPIRES_IN`, `CORS_ORIGINS`, `KAKAO_CLIENT_ID`/`KAKAO_CALLBACK_URL`. `KAKAO_REST_API`/`YES24_API_KEY` stay optional, because the code reads them with `configService.get`, not `getOrThrow`.
  - App-wide providers are registered through `APP_INTERCEPTOR`/`APP_FILTER`/`APP_GUARD`. The guard is `ThrottlerGuard`, a 100 req/min default; `AUTH_THROTTLE` tightens it for auth (see Auth).
- **Database**: [prisma/schema.prisma](prisma/schema.prisma), against the `docker-compose.yml` MySQL.
  - `PrismaService` logs SQL (`query`) outside production, so N+1s show up at runtime.
  - `PrismaModule` is `@Global()`, so services can inject `PrismaService` without importing it.
  - Prisma is **pinned exactly** to `6.12.0` (no caret). 6.13+ pulls a vulnerable `deepmerge-ts` via `@prisma/config`, so bump it deliberately.
  - Core domain: `Book` (keyed by unique `isbn`), `User`, `MyBook` (unique `[userId, bookId]`), `ReadingLog`, `Quote` (on `MyBook`, optionally linked to a `ReadingLog`), `Tag`/`MyBookTag`, `ReadingGoal`, `BookNote` + `BookNoteSection`, `CustomBookNoteTemplate` + `CustomBookNoteTemplateSection`.
  - Several `userId` FKs deliberately skip `onDelete: Cascade`, because MySQL rejects "multiple cascade paths" where a cascade already arrives via `MyBook`. Read the schema comments before adding cascades.
- **Response envelope** (`src/common/response`): `ResponseDtoInterceptor` wraps every response as `{ success, statusCode, message, data }`, and `ResponseExceptionFilter` normalizes every exception to the same shape. Set the message with `@ResponseMessage('...')`. The envelope's `statusCode` is read off `res.statusCode`, so it always equals the HTTP status.
  - **Swagger decorators for the envelope** (`src/common/swagger`, documentation only; nothing there changes a response) — never `@ApiOkResponse`/`@ApiResponse` with a bare DTO, which documents the *unwrapped* body:
    - `@ApiResponseDto(Dto, { isArray?, description?, status?, nullable? })` — 200 with `data`. Pass `nullable: true` when the handler can return `null` (e.g. "not shelved" instead of a 404); a description alone doesn't reach generated client types.
    - `@ApiCreatedResponseDto(Dto)` — for a `POST` **without** `@HttpCode`. Nest answers 201 there, so documenting 200 is a lie.
    - `@ApiVoidResponseDto(description?)` — handler returns nothing (every `DELETE`, `logout`, `refresh`). The envelope still goes out, just with no `data` key; omitting the decorator documents an empty body instead.
    - `@ApiIdParam(name, description, { badRequest? })` — every `ParseIntPipe` path param. It declares the param and its 400 together. Same-status responses overwrite each other, so that route's other 400 causes go in `badRequest`, not in a second `@ApiErrorResponse(400, …)`.
    - `@ApiErrorResponse(status, description)` / `@ApiUnauthorizedResponse()` — every error shares one schema (`ResponseDto`), so these declare only *which* statuses are reachable. Describe the cause; "404" alone doesn't say whether the parent or the resource was missing.
  - **`nullable: true` needs an explicit `type`.** `@ApiProperty({ nullable: true })` on a `string | null` field reflects `design:type` as `Object` and emits `{ type: "object" }`, which makes generated clients unusable. Always pass `type: String`/`type: Number`/`type: Date` (see [book-image.api-property.ts](src/books/dto/book-image.api-property.ts)).
  - A response field that is always present but can be `null` uses `@ApiProperty` + `nullable`, not `@ApiPropertyOptional` — the key is not optional, its value is.
  - Every `number` in the spec becomes `integer` (`markNumbersAsInteger` in [src/swagger.ts](src/swagger.ts)), because every number in this API is whole. A fractional field must opt out with `format: 'double'`, or it will be documented as an integer.
  - Error responses use `ErrorResponseDto` (`success: false`, no `data`), and every response carries an example with its own status code. The shared `ResponseDto` schema has no `statusCode` example and no `data`, because `allOf` merging lets those win over the per-response values (Postman's importer then shows 201s as 200 and errors as successes).
- **Shared helpers** (`src/common`):
  - `PaginationUtil` (`getSkipTake`/`getPaginationMeta`): Prisma `skip`/`take` plus `PaginationMeta`.
  - `PrismaErrorUtil` (`isUniqueConstraintViolation`/`isRecordNotFound`/`isForeignKeyViolation`): detects P2002/P2025/P2003, so services can map them to 409/404/401.
  - `normalizeIsbn13`: the ISBN rule for all user input.
  - `formatDateOnly`: a `@db.Date` value (UTC midnight) → `'YYYY-MM-DD'`. Calendar dates such as `pubDate` go out in that form, never as a `Date`. A serialized `Date` is `...T00:00:00.000Z`, which a client in a timezone behind UTC reads as the previous day.
- **Request logging** (`src/common/logging/logging.middleware.ts`): Express middleware, deliberately **not** an interceptor. Interceptors run only after guards, so they'd miss 401s and 429s.
  - It assigns `request.id` (typed in [src/types/express.d.ts](src/types/express.d.ts)) and returns it as `X-Request-Id`.
  - `ResponseExceptionFilter` logs the same id with 5xx stack traces, so a user report can be matched to both log lines.
- **Page bounds** (`src/common/book-page.util.ts`):
  - `assertWithinTotalPage(page, totalPage, message)` is the only place the "page can't exceed total" check lives; don't re-inline it.
  - Always pass it `resolveTotalPage(myBook)` (`myBook.totalPage ?? myBook.book.totalPage`), never `book.totalPage` directly. Otherwise the user's own page count (see `my-book`) is ignored. That's why `MyBookService.assertOwnership` and `ReadingLogService.getTotalPage` select both fields.
  - "Unknown" is `null` only, and providers must write `null`, never `0`. The util still skips `0` defensively, since a stray `0` would block every page update.
- **Health** (`GET /health`): a terminus Prisma ping. It has no guard, because it's for infra probes.

### Auth

`src/auth`: local (email/password) and Kakao OAuth login. It issues a JWT **access + refresh token pair as httpOnly cookies**. There is no Bearer scheme — `AccessTokenStrategy` reads only the cookie. Swagger declares two `apiKey`-in-cookie schemes named after the cookies themselves; pass `addCookieAuth`'s third argument (`securityName`), or both register as `cookie` and the second overwrites the first. Mark guarded endpoints with `@ApiAccessCookieAuth()` / `@ApiRefreshCookieAuth()` (`src/auth/decorators`) or Swagger shows them as public. Do **not** mark `OptionalAccessTokenGuard` endpoints — declaring security there would claim the cookie is required.

- `POST /auth/signup|login|kakao/callback` set `access_token` (path `/`) and `refresh_token`. The refresh cookie's path is `/api/auth` only (`REFRESH_TOKEN_COOKIE_PATH` in [auth.constants.ts](src/auth/auth.constants.ts)). `POST /auth/refresh` reissues the access token.
- **Ending a session.** Tokens are stateless, so a deleted account's tokens stay validly signed.
  - `RefreshTokenStrategy` checks `UserService.exists` and 401s a missing user, so a withdrawn account can't mint new access tokens.
  - The access-token guard does **not** hit the DB (15-minute lifetime, every request).
  - `GET /auth/me` maps a missing user to 401, not 404, so the client's shared 401 handling logs them out.
  - Creating a row with a direct `userId` FK (`MyBook`, `ReadingGoal`, `CustomBookNoteTemplate`) for a missing user fails with P2003. The service maps it to `WithdrawnUserException` (401), never a 500. Write `userId` as a scalar, not `user: { connect }`: `connect` reports the same case as P2025, which can't be told apart from "record not found". Only a `userId` FK maps to 401; any other FK violation stays a 500, because it is a server bug.
  - Every "withdrawn account" 401 throws `WithdrawnUserException` (`src/common`), so the message is defined once.
  - `DELETE /user/:id` clears both cookies. It uses the same `clearAuthCookies` ([auth-cookie.util.ts](src/auth/auth-cookie.util.ts)) as logout.
- Guards (`src/auth/guards`):
  - `AccessTokenGuard` returns 401 without a valid cookie; it's the default for logged-in endpoints.
  - `OptionalAccessTokenGuard` never rejects. `@CurrentUser()` becomes `JwtPayload | undefined`. No controller uses it since `public-review` was removed; it stays for the next anonymous-read endpoint.
  - When a controller mixes guarded and public endpoints, apply the guard **and** `@ApiAccessCookieAuth()` **per method** (see `BookNoteController`, whose `GET templates` is public). Controller-level and method-level `@UseGuards()` are cumulative, so a controller-wide `AccessTokenGuard` would still 401 anonymous callers, and a controller-wide cookie decorator would document the public route as protected.
- `signup`/`login`/`kakao/callback` share `AUTH_THROTTLE` (5 req/min) against brute force and spam signups.

### Ownership validation pattern

Every resource is scoped to its owner. *How* depends on whether the model has a direct `userId` column:

- **Direct `userId`** (`MyBook`, `ReadingGoal`, `CustomBookNoteTemplate`): one atomic query, `update/delete({ where: { id, userId } })`. Prisma accepts extra scalar filters beside the unique key.
  - `MyBookService.assertOwnership(userId, myBookId)` is the single source of truth for `MyBook` ownership. `ReadingLogService`, `MyBookTagService` and `BookNoteService` call it instead of re-implementing `findFirst({ id, userId })`.
- **Ownership only through a relation** (`ReadingLog`, `MyBookTag`, `BookNote`/`BookNoteSection`): `update()`/`delete()` can't filter through a relation, so these services **assert, then mutate**. First `findFirst({ where: { id, myBook: { userId } } })`, throwing 404 on a miss, then a plain `update/delete({ where: { id } })`. A `deleteMany` with the relation filter that 404s on `count === 0` is the one-query alternative (`BookNoteService.remove`).
- **Never filter with a possibly-`undefined` `userId`.** Prisma silently drops `undefined` filter keys, so `{ myBook: { userId: undefined } }` matches every row. Guarded endpoints always have a `userId`; any future anonymous read must omit the owner branch, not pass `undefined`.
- **No `User` relation reaches a response without an explicit `select`.** `User` holds `password`/`email`/`birthday`/`gender`, so a bare `include: { user: true }` leaks the password hash.
- **Responses pick fields; they never `omit`.** `omit: { password: true }` ships every column added later (that is how `providerId` leaked). `User` responses go through `UserResponseSelect` (queries) or `toUserResponse` (rows that carry `password` for login checks), both in [user-response.select.ts](src/user/user-response.select.ts). Other models likewise use a `select` constant that matches their response DTO, never internal FKs such as `userId`/`bookId`.

### Adding a feature module

Each step points to the rule that explains it; read that section, not only this list.

1. **Schema.** Change [prisma/schema.prisma](prisma/schema.prisma), then `npm run prisma:migrate`. Choose a direct `userId` or ownership through `MyBook` (see the ownership pattern above), and check the schema comments before adding a cascade. A nullable column inside a unique key doesn't stop duplicates (see `reading-goal`).
2. **Files.** `src/<name>/`: `<name>.module.ts`, controller, service, `dto/`, and a `select` constant for responses in `<name>.constants.ts`. Register the module in `AppModule`.
3. **Service.**
   - Scope every query to the owner. Children of `MyBook` call `MyBookService.assertOwnership`.
   - Return fields through the `select` constant, typed `satisfies Prisma.<Model>Select & Record<keyof ResponseDto, true>`. No `omit`, and no internal FKs.
   - Map Prisma errors with `PrismaErrorUtil`: P2002 → 409, P2025 → 404, a `userId` P2003 → `WithdrawnUserException`.
   - Use the shared rules instead of re-inlining them: `assertWithinTotalPage(page, resolveTotalPage(myBook))` for pages, `formatDateOnly` for calendar dates, `normalizeIsbn13` for ISBN input.
4. **Controller.**
   - Add `AccessTokenGuard` + `@ApiAccessCookieAuth()`, per method if some routes are public.
   - Set the message with `@ResponseMessage`.
   - Document responses with the envelope decorators: `@ApiResponseDto`, `@ApiCreatedResponseDto`, `@ApiVoidResponseDto`, `@ApiIdParam`, `@ApiErrorResponse` with the cause.
5. **DTOs.** Check the length of free text bound for a `VARCHAR` with a `u`-flag regex (`TrimmedText` in [save-custom-book-note-template.dto.ts](src/book-note/dto/save-custom-book-note-template.dto.ts)), not `@MaxLength`: that one skips emoji variation selectors, so 30 × `❤️` passes `@MaxLength(30)` but is 60 characters to MySQL, a 500. Give `nullable` fields an explicit `type`. A fractional number needs `format: 'double'`, because every other number is documented as an integer.
6. **Tests.**
   - A service spec that asserts authorization conditions with `callWhere`.
   - An e2e spec (`test/support`) for whatever depends on real queries, constraints or transactions.
7. **Contract.** Check `/api-json`. If the change breaks a response the client already uses, say so in the merge commit body. The client is updated separately.

### Domain modules

- **`user`**: "my account" only. There is no `POST /user` (that's `POST /auth/signup`, which also issues the session cookies) and no list endpoint — nothing in the product shows other people's email/birthday/gender, and a guard alone wouldn't fix that. `GET`/`PATCH`/`DELETE /user/:id` sit behind `AccessTokenGuard` and `assertSelf` (403 on someone else's id). The identity check lives in the controller, not the service: `User`'s owner is itself, so there's no relation to filter on and `UserService` keeps its single-`id` signature.
  - **A social account's identity is `(provider, providerId)`, never `email`.** `User.providerId` (unique with `provider`; `null` for `LOCAL`) holds the provider-side id (Kakao member number). `email` is contact info only and is `null` for Kakao users, because Kakao's email scope needs business verification. Never encode identity into `email` (a synthetic email as identity orphans the account the moment it's changed). Responses expose `email: string | null`.
  - `AuthService.loginWithSocialProvider` looks up by `findBySocialIdentity`, and `createOAuthUser` turns a `(provider, providerId)` P2002 (two first logins racing) into "return the winner". A real email that collides with another account (e.g. a local signup) is still a 409, never an automatic merge.
  - `PATCH /user/:id` lets a social account change its contact email but rejects `password` (400): that would open a local login path on a social account, which is its own feature (and needs a required email).
- **`my-book`**: a user's copy of a book (status, rating, `currentPage`; unique `[userId, bookId]`). It exports `MyBookService`.
  - `buildStatusTransition` is the status state machine: `WANT_TO_READ` → `CURRENTLY_READING` → `READ`, with `startedAt`/`finishedAt`/`readCount` side effects.
  - `MyBook.totalPage` is a **user-entered page count**, and `null` means "use `Book.totalPage`". It exists because old books often have no page count anywhere, and e-books and other editions paginate differently under one ISBN. Set it with `PATCH /my-book/:id { totalPage }`; `null` clears it. Responses carry both it and `book.totalPage`, and the client's progress denominator is `totalPage ?? book.totalPage`.
  - `assertPageConsistency` compares the post-update `currentPage` with the post-update effective total. When `totalPage` changes (including when it's cleared), it also rejects a total below the highest existing `ReadingLog.endPage`, which would make those logs un-editable.
- **`reading-log`**: reading sessions under a `MyBook`. Create, update and remove re-sync the parent `MyBook` in the same transaction.
  - `syncProgressFromLatestReadingLog` recomputes from the *actual* latest log, not the triggering DTO, so editing an older log can't corrupt progress. `startReadingIfWantToRead` promotes `WANT_TO_READ` on the first log (create only).
  - `ReadingLogService` is **not exported**. Deleting a log does not delete its quotes; their `readingLogId` becomes `null` (see `quote`).
  - **`date` is a calendar date, not an instant.** It's the day the user assigns the session to, so it's never derived from `startTime`. It arrives as `'YYYY-MM-DD'` and becomes **UTC midnight** (`toRecordDate`). A local-midnight datetime would shift a day under `@db.Date` in KST. The parse must round-trip (`'2025-02-30'` otherwise rolls to March 2). Future dates are rejected, because `date` is the first `orderBy` key for "latest", and a log dated 2099 would freeze `currentPage` forever.
  - `readingMinutes` is always derived from `startTime`/`endTime` (recomputed on update), never accepted from the client.
  - Feelings go in free-text `memo`. Build the aggregating screen *before* reintroducing any structured field (like the removed `readingMood`).
  - `findAll` **always** scopes by `myBook: { userId }`. `myBookId` is an optional narrowing filter (omit it for the cross-book timeline). `from`/`to` (`parseDateOnly`) may be in the future, unlike recording. Items carry `book` (title/thumbnail).
- **`quote`**: a quote belongs to a `MyBook` (`myBookId`, required, cascade). Which reading session it came from is an **optional** link (`readingLogId`, `onDelete: SetNull`). The client picks the link from the book's existing logs (a select with "no link"), so a quote never creates a log and deleting a log never deletes quotes.
  - Ownership is relation-only through `MyBook`: `create`/`findAll` call `MyBookService.assertOwnership`, single-quote reads and mutations filter `myBook: { userId }` (assert, then mutate).
  - A given `readingLogId` must belong to the **same** `myBookId` (`assertReadingLogInMyBook`, 404 otherwise). The book's ownership is already checked, so `{ id, myBookId }` is enough. `PATCH { readingLogId: null }` unlinks; `myBookId` is immutable.
  - `page` goes through `assertWithinTotalPage(page, resolveTotalPage(myBook))`.
  - `GET /quote?myBookId=` (required) lists the book's quotes ordered `page, id`; `readingLogId` narrows it. Items carry `readingLogDate` (`formatDateOnly` of the linked log's `date`, or `null`) so the client can show "read on 10/3" without a second request.
  - `MyBook` deletion reaches `Quote` by two paths (direct cascade, and `ReadingLog` → SET NULL). MySQL accepts one SET NULL path; this is covered by [test/quote.e2e-spec.ts](test/quote.e2e-spec.ts). It says nothing about two *cascade* paths (the `userId` note above).
- **`public-tag`**: `GET /public-tag?isbn=&limit=` (no guard; `limit` 1–50, default 20). It's the one cross-user aggregate left, kept as an **input aid**: when a user tags a book, the client suggests the tags others put on that book (and should fall back to the user's own frequent tags, since most books have none yet). It is **not** a public tag cloud.
  - It returns `[{ tagId, value, count }]` ordered `count DESC, tagId ASC`, where `count` = `MyBook`s carrying the tag.
  - An unshelved book returns `[]`, not a 404.
  - `isbn` is normalized with `normalizeIsbn13`. An invalid value transforms to `false`, not `null`, because `@IsOptional` treats `null` as absent and would silently return the global aggregate instead of a 400.
  - **Privacy:** only tags used by ≥ `PUBLIC_TAG_MIN_DISTINCT_USERS` (2) **distinct users** appear. `Tag.value` is free text, so ranking by `count` alone would publish one person's private tag.
  - That filter isn't expressible in `groupBy`, so this is the one `$queryRaw` (`Prisma.sql`, so specs can assert SQL and values). `COUNT(*)` returns `BigInt`; convert it to `number` before responding.
- **`tag`** / **`my-book-tag`**: `Tag` is a shared, deduplicated vocabulary (unique `value`) with no owner or create/delete endpoint.
  - It's created only via `TagService.findOrCreate`, which does an upsert and, on P2002, catches and refetches, like `BooksService.findOrCreate`.
  - `GET /tag?query=` autocompletes on `value` OR `chosung`, the Korean initial consonants from `es-hangul`'s `getChoseong`. `chosung` is internal: always exclude it with an explicit `select` (`MyBookTagSelect`).
  - Removing the last `MyBookTag` does **not** delete its `Tag`. An inline "delete if orphaned" check races a concurrent attach and could cascade-delete that request's new row. Orphan cleanup belongs in a batch job.
- **`reading-goal`**: a yearly (`month: null`) or monthly target per `ReadingGoalMetric`, unique `[userId, year, month, metric]`.
  - **A yearly goal is stored as `month = 0`**, not `NULL` (`YEARLY_GOAL_MONTH`). MySQL unique indexes treat `NULL`s as distinct, so with `NULL` the same yearly goal could be created any number of times. The API still says `month: null`; `ReadingGoalService` converts both ways, and nothing else should see the `0`. This is covered by [test/reading-goal.e2e-spec.ts](test/reading-goal.e2e-spec.ts).
  - Any future nullable column in a unique key has the same trap.
  - It has a direct `userId`, so updates and deletes are one-step.
  - `year`/`month`/`metric` are immutable identity (not in `UpdateReadingGoalDto`). Changing them means delete + recreate.
- **`book-note`**: a private, book-level note per `MyBook` (unique `myBookId`), written against a reading-method template (`BookNoteTemplate`: 한 문장 정리, 본깨적, KWL, 3-2-1, 자유, or the user's own, `CUSTOM`). It's **private only**: no `isPublic`, no feed, no likes (the app is personal-first).
  - `BOOK_NOTE_TEMPLATES` (`book-note.templates.ts`) is the single source for the **built-in** templates' section keys, labels, prompts and `maxLength`. It `satisfies Record<BuiltInBookNoteTemplate, …>` (every enum value but `CUSTOM`), so a new enum value without a definition fails `tsc`. `GET /book-note/templates` serves it, and the client must not hardcode the copy. **Never rename or remove a section `key`** that has saved rows; responses drop keys the template doesn't define.
  - **User templates** (`CustomBookNoteTemplate`, `/book-note/custom-templates`, private to their owner) live in the DB. Both sources become `BookNoteSectionDefinition[]` (`builtInSectionDefinitions`, `customSectionDefinitions`), and the section utils only see that, never where it came from.
    - Editing a template changes the notes already written with it. Section `key`s are server-generated, never derived from the label, so a rename keeps the text attached.
    - **Template and section rows are never deleted**, only marked (`deletedAt`, `removedAt`), because existing notes read their labels and prompts from them. A removed section shows (`removed: true`) and is editable only in notes that have content for it; a blank for an already empty one is accepted as a no-op, so a retried save doesn't reject the other sections. A deleted template still works for notes already using it and is a 404 for any other.
    - `BookNote.customTemplateId` must stay `onDelete: SetNull`. With `Restrict`, MySQL deletes the template before the note on account withdrawal and the whole delete fails ([test/custom-book-note-template.e2e-spec.ts](test/custom-book-note-template.e2e-spec.ts) covers it).
    - `template === 'CUSTOM'` if and only if `customTemplateId` is set. MySQL rejects a `CHECK` on a `SetNull` column, so `BookNoteService.resolveTemplate` enforces it. "Did the template change?" compares **both** fields, or switching between two user templates would keep the old sections.
    - Note responses carry each section's `prompt`/`maxLength` and `customTemplate`, because a deleted template is in no list the client could look it up in.
  - Sections are **rows** (`BookNoteSection`, unique `[bookNoteId, key]`), not JSON, so per-section `updatedAt` survives (KWL's before/after timing) and a future "all my 적용할 것" view is a plain query. An empty section has **no row**; `toBookNoteSections` expands every template section in order, with `''`/`null` for missing ones, so responses always carry the full template.
  - Routes are keyed by `myBookId` (`/book-note/by-my-book/:myBookId`; the note is the only child of its `MyBook`). `GET` returns `null` for "not written" and "not mine" alike. `PUT` upserts in one `$transaction`: it updates only the sections sent (partial save), deletes rows for whitespace-only sections, and wipes all rows when the template changes. Validation (`partitionBookNoteSections`) runs before the transaction, so a 400 never touches the DB.
  - Ownership is relation-only (`MyBook`): reads and deletes filter `myBook: { userId }`, and `PUT` calls `MyBookService.assertOwnership` first. There is no `userId` FK, for the usual multiple-cascade-path reason.
- **Books module** (`src/books`): `BooksController` serves search (`GET /books`, Kakao) and detail (`GET /books/detail/:isbn`); `BooksService` owns `Book` rows.
  - Providers live under `src/books/providers/{kakao,yes24}` and share one shape: inject `HttpService` + `ConfigService`, call the API through `firstValueFrom`, turn failures into `BadGatewayException` in `catchError` (not found → `NotFoundException`), and map the response with a static `.from(...)`. They are re-exported via `providers/index.ts`.
  - Each implements `BookMetadataProvider` (`providers/book-metadata-provider.ts`) and returns a `BookMetadataPatch`: only the `Book` fields that source actually supplies. A field the source doesn't provide has **no key**; `null` means "this source has no value." Never pad a patch with `null`s to look like a full `Book`.
  - Env: `KAKAO_REST_API`, `YES24_API_KEY`. Both are optional at boot, but a missing `YES24_API_KEY` fails silently (warning only): `totalPage` and `url` disappear.
  - **Search results vs `Book`.** Search returns a throwaway candidate list. `Book` is the canonical record, keyed by ISBN-13, and is created **only when shelving** (`MyBookService.create` → `BooksService.findOrCreate`). Only the normalized `isbn` crosses from one to the other, and the server re-fetches the metadata. So the two may differ in detail, never in *which book*. That is why ISBN handling lives on the server.
    - Search items carry flat `isbn: string | null` (ISBN-13) + `identifierType: 'ISBN' | 'ISSN' | 'UNKNOWN'`, both from `parseKakaoIdentifier`; its doc comment lists Kakao's real `isbn` formats. It checks the 13-digit token first and **never falls back to the 10-digit token when the 13-digit one is an ISSN** (the 10-digit part can pass the ISBN-10 checksum and map to an unrelated book). `normalizeIsbn13` (common) stays strict, because it validates user input.
    - ISSN/UNKNOWN items are marked, not filtered out, so page sizes match `meta`. `pubDate` is sent as `'YYYY-MM-DD'`, never as Kakao's KST-midnight `datetime`, and `BookDetailResponseDto` and the `my-book` detail use the same form (`formatDateOnly`), so one book's date looks the same on every screen.
    - Search items carry only what the result card renders, plus `isbn`. Kakao's `contents` and `status` are dropped, and a spec pins the key list.
    - Pagination: compute `meta` from `min(pageable_count, KAKAO_MAX_PAGE * size)` and let `is_end` override it; never use `total_count`. `pageable_count` caps at 1000, and beyond the last page Kakao silently repeats that page, so a `total_count`-based `hasNextPage` loops infinite scroll over duplicates.
  - **`GET /books/detail/:isbn` reads the DB and never writes it.** It returns the `Book` row if the book is shelved, so the detail page matches the shelf; otherwise it does an external lookup that is **not saved**. A GET must be side-effect-free, and a `Book` row should mean "someone shelved this."
    - `:isbn` goes through `BookIsbnParamDto`, the same `normalizeIsbn13` rule as `CreateMyBookDto`/`MyBookIsbnParamDto`.
    - The response is `BookDetailResponseDto`, an explicit field list that never includes `id`/`createdAt`/`updatedAt`.
    - It is deliberately separate from `BookLookupResDto`, the internal create-input type, which must match `Book` field for field. An extra field fails at runtime in Prisma, not at compile time. Only the merge result has that shape; provider patches don't.
  - **External lookup = `BookLookupService`**, called only from the private `BooksService.lookup()`, the one place to change when swapping providers.
    - **Which source fills which field lives in one table**: `BOOK_MERGE_POLICY` in [book-merge-policy.ts](src/books/book-merge-policy.ts), a per-field source priority list. `mergeBookMetadata` takes the first source with a value (a missing key, `null`, `''` and `[]` all count as no value), but today every field has exactly one source, so nothing falls through. The title always comes from Kakao, so *which book* never mixes. The table `satisfies Record<keyof BookMetadataPatch, …>`, so adding a `Book` field without a policy entry fails `tsc`. Change sources here, not in `BookLookupService`, which only calls providers and handles failures.
    - `BOOK_BASE_SOURCES` (`kakao` only) lists the sources that can create a row. Search is Kakao too, so anything searchable is shelvable, and the client shelves only from search results. It stays a list, and `assertBaseFound` stays generic, so a fallback source is a one-line change. **If barcode or manual ISBN entry is ever added, revisit a fallback source.**
    - **There is no 국립중앙도서관 (NL) provider.** It was measured and removed: it added almost nothing, and as a `totalPage` backup it disagreed with YES24 on most books, so one book would get different counts depending on when it was shelved. Data lives in the git-ignored `docs/ralplan-nl-provider.md`.
    - YES24 (`Yes24BookSearchService`) fills only `totalPage` and `url`. The policy enforces this even if the YES24 patch carried more. That's deliberate: YES24 confirmed that storing the page count and product link of books users shelved is fine, but nothing beyond that was approved, and its terms (제6조) forbid systematically building a separate DB. So a book found only on YES24 is still a 404, never a YES24-built row. Don't widen what YES24 contributes without asking YES24 first.
    - When YES24 is down or lacks the book, `Book.totalPage` stays `null` for good (rows never update); the user fills it with `PATCH /my-book/:id { totalPage }`. When Kakao's `authors` is empty, `BooksService.findOrCreate` logs a warning on create only (not on the unsaved detail lookup), so the rate can be counted later.
    - **`Book.url` holds only the YES24 product link, and it's an attribution obligation.** The terms require any screen showing YES24 data to credit YES24 and link to its product page, so both `BookDetailResponseDto` and the `my-book` detail carry it and the client must render it. Providers return `url: null` (Kakao's own `url` is a Daum search page and is dropped), and `BookLookupService` sets it from YES24 only. Never fall back to another link, or the client can't tell whether to show the YES24 credit.
    - **There is no book description.** This is a reading-log app, so no screen needs a publisher blurb, and the YES24 link covers "tell me more." Kakao's is only a truncated preview, and YES24's blurb would be copyrighted text stored permanently against its terms. Build the screen first before reintroducing it (same rule as `readingMood`). Search items don't carry it either.
    - **There is no subtitle either.** Kakao has no subtitle field, and only YES24 fills it reliably, which its storage approval (pages and link only) doesn't cover.
    - Both are called in parallel, and YES24 failures are ignored (logged). A Kakao 404 is a 404.
    - **A Kakao 5xx is rethrown, never replaced by another source.** `Book` is never updated after creation (`findOrCreate`'s `update: {}`), so a row built during an outage would keep its gaps forever. Retrying later is better.
    - Provider quirks (Kakao cover-URL extraction; YES24's 404-with-`GOODS_002` for "not found") are documented in `kakao-lookup-res.dto.ts` and `yes24-book-search.service.ts`, and pinned by specs built from real responses. Read those before changing them.
    - Shared parsing lives in `providers/book-metadata.util.ts` (`parseUtcDate`); don't re-inline it per provider.
  - Cover fields: `thumbnail` is at most 120×174, for small UIs; `coverImage` is the original, and its size varies per book. Their Swagger text lives in `dto/book-image.api-property.ts`.

### Testing

- Unit tests are `src/**/*.spec.ts`. Every domain service has one; `PrismaService` is the only exception.
- E2E tests are `test/*.e2e-spec.ts` ([test/jest-e2e.json](test/jest-e2e.json)). They boot the real `AppModule` with `main.ts`'s pipe, cookie and prefix setup (`createE2eApp` in [test/support/e2e-app.ts](test/support/e2e-app.ts), with `signup` for a session cookie).
  - They run against a **separate database**: the dev DB name plus `_test` (`book_habit_nest_test`), or `TEST_DATABASE_URL` if set. `setup-env.ts` points `DATABASE_URL` there before `AppModule` loads; the dev server and dev data are never touched.
  - `global-setup.ts` runs once per `npm run test:e2e`: `prisma migrate deploy` (creating the DB if needed), then **truncates every table**. So tests need no cleanup, but must not depend on rows from another spec file (files run in parallel).
  - [test-database.ts](test/support/test-database.ts) refuses a `TEST_DATABASE_URL` whose name doesn't end in `_test`, because the setup wipes it.
  - Signup is throttled to 5/min per app instance (`AUTH_THROTTLE`), so keep each spec file at 5 signups or fewer.
  - Shelving goes through Kakao, so specs create `Book`/`MyBook` rows with Prisma directly.
- Controllers, guards, pipes and interceptors have **no unit tests by design**; they belong in e2e. [test/auth.e2e-spec.ts](test/auth.e2e-spec.ts) exercises the auth guards over real cookies.
- Shared test helpers live in `src/common/testing/test-helpers.ts` (`createPrismaError`, `firstCallArg`, `callWhere`, `callData`, `fakeAxiosResponse`). They are test-only: not exported from `src/common/index.ts` and excluded from the build. Import them instead of redefining them.
- **Mocked Prisma does not evaluate `where`.** A test that asserts only `data` still passes after the `userId`/relation filter is deleted. Whenever a query carries an authorization condition, assert it with `callWhere(...)`.
- Test private logic through its public method (e.g. `buildStatusTransition` via `update`).
- Mocked Prisma says nothing about real queries, constraints or `$transaction` rollback. Anything that depends on those belongs in e2e.

ESLint is flat config ([eslint.config.mjs](eslint.config.mjs)) with `typescript-eslint` + `eslint-plugin-prettier`. Prettier ([.prettierrc](.prettierrc)): single quotes, trailing commas.
