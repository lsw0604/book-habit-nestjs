import { Prisma } from '@prisma/client';

export class PrismaErrorUtil {
  static isUniqueConstraintViolation(
    error: unknown,
    field: string,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      PrismaErrorUtil.targetIncludes(error.meta?.target, field)
    );
  }

  static isRecordNotFound(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    );
  }

  /** 관계 `connect`로 만든 행은 같은 FK 문제가 P2025로 나서 여기서 잡히지 않는다. */
  static isForeignKeyViolation(
    error: unknown,
    field: string,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2003' &&
      PrismaErrorUtil.targetIncludes(
        error.meta?.constraint ?? error.meta?.field_name,
        field,
      )
    );
  }

  private static targetIncludes(target: unknown, field: string): boolean {
    if (typeof target === 'string') {
      return target.includes(field);
    }
    if (Array.isArray(target)) {
      return target.some((t) => typeof t === 'string' && t.includes(field));
    }
    return false;
  }
}
