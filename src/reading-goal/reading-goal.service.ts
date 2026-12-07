import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaErrorUtil, WithdrawnUserException } from '../common';
import { CreateReadingGoalDto } from './dto/create-reading-goal.dto';
import { UpdateReadingGoalDto } from './dto/update-reading-goal.dto';
import {
  ReadingGoalResponseSelect,
  YEARLY_GOAL_MONTH,
} from './reading-goal.constants';

type ReadingGoalRow = Prisma.ReadingGoalGetPayload<{
  select: typeof ReadingGoalResponseSelect;
}>;

@Injectable()
export class ReadingGoalService {
  constructor(private readonly prismaService: PrismaService) {}

  async create(userId: number, dto: CreateReadingGoalDto) {
    try {
      const created = await this.prismaService.readingGoal.create({
        data: { ...dto, month: dto.month ?? YEARLY_GOAL_MONTH, userId },
        select: ReadingGoalResponseSelect,
      });
      return this.toResponse(created);
    } catch (error) {
      if (PrismaErrorUtil.isUniqueConstraintViolation(error, 'userId')) {
        throw new ConflictException('이미 등록된 독서 목표입니다.');
      }
      // 탈퇴 후 남은 access token(수명 15분)으로 만들면 userId FK가 없어 P2003이 난다.
      if (PrismaErrorUtil.isForeignKeyViolation(error, 'userId')) {
        throw new WithdrawnUserException();
      }
      throw error;
    }
  }

  async findAll(userId: number, year?: number, month?: number) {
    const where: Prisma.ReadingGoalWhereInput = {
      userId,
      ...(year !== undefined && { year }),
      ...(month !== undefined && { month }),
    };

    const goals = await this.prismaService.readingGoal.findMany({
      where,
      select: ReadingGoalResponseSelect,
      // 연간 목표(month 0)가 그 해의 월간 목표들보다 먼저 온다.
      orderBy: [{ year: 'desc' }, { month: 'asc' }],
    });
    return goals.map((goal) => this.toResponse(goal));
  }

  async findOne(userId: number, id: number) {
    const readingGoal = await this.prismaService.readingGoal.findFirst({
      where: { id, userId },
      select: ReadingGoalResponseSelect,
    });

    if (!readingGoal) {
      throw new NotFoundException('독서 목표를 찾을 수 없습니다.');
    }

    return this.toResponse(readingGoal);
  }

  async update(userId: number, id: number, dto: UpdateReadingGoalDto) {
    await this.findOne(userId, id);

    const updated = await this.prismaService.readingGoal.update({
      where: { id, userId },
      data: { ...dto },
      select: ReadingGoalResponseSelect,
    });
    return this.toResponse(updated);
  }

  async remove(userId: number, id: number) {
    try {
      await this.prismaService.readingGoal.delete({ where: { id, userId } });
    } catch (error) {
      if (PrismaErrorUtil.isRecordNotFound(error)) {
        throw new NotFoundException('독서 목표를 찾을 수 없습니다.');
      }
      throw error;
    }
  }

  // DB의 month 0(연간)을 API 계약의 null로 되돌린다.
  private toResponse({ month, ...rest }: ReadingGoalRow) {
    return { ...rest, month: month === YEARLY_GOAL_MONTH ? null : month };
  }
}
