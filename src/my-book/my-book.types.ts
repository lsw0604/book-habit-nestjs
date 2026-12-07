import { Prisma } from '@prisma/client';
import { MyBookDetailSelect, MyBooksListSelect } from './my-book.constants';

export type MyBookDetail = Prisma.MyBookGetPayload<{
  select: typeof MyBookDetailSelect;
}>;

export type MyBookList = Prisma.MyBookGetPayload<{
  select: typeof MyBooksListSelect;
}>;
