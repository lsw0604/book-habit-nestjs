import { Prisma } from '@prisma/client';

export class PrismaErrorUtil {
  /** Prisma P2002(유니크 제약 위반) 에러이면서 error.meta.target에 field가 포함되는지 확인한다. */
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

  /** Prisma P2025(레코드 없음) 에러인지 확인한다. */
  static isRecordNotFound(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    );
  }

  /**
   * Prisma P2003(외래 키 위반) 에러이면서 위반한 제약에 field가 포함되는지 확인한다.
   * 탈퇴한 계정의 토큰으로 userId FK를 가진 행을 만들 때 난다. 관계 `connect`로 만들면
   * 같은 상황이 P2025로 나므로, userId는 스칼라로 넣어야 이걸로 잡힌다.
   */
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
