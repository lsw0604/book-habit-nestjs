import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Provider } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PrismaErrorUtil } from '../common';
import { UserResponseSelect } from './user-response.select';

const PASSWORD_SALT_ROUNDS = 10;

export type CreateOAuthUserInput = {
  providerId: string;
  email: string | null;
  name: string;
  provider: Provider;
  profile?: string;
};

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createUserDto: CreateUserDto) {
    const hashedPassword = await bcrypt.hash(
      createUserDto.password,
      PASSWORD_SALT_ROUNDS,
    );

    try {
      return await this.prisma.user.create({
        data: { ...createUserDto, password: hashedPassword },
        select: UserResponseSelect,
      });
    } catch (error) {
      throw this.mapUniqueConstraintError(error);
    }
  }

  // 소셜 로그인(OAuth)으로 새로 만드는 유저용. password 없이 가입하는 경로라
  // bcrypt.hash를 거치지 않음 - create()는 로컬 회원가입 전용으로 password가 필수임.
  // findByEmail()과 마찬가지로 AuthService 내부용이라 password를 omit하지 않음
  // (반환값을 그대로 컨트롤러 응답으로 내보내면 안 됨).
  //
  // 같은 계정의 첫 로그인이 동시에 두 번 들어오면 (provider, providerId) 유니크에서 한쪽이
  // 진다. 그 경우 실패시키지 않고 먼저 만들어진 유저를 돌려줘 두 요청이 같은 유저로
  // 수렴하게 한다(BooksService.findOrCreate와 같은 패턴).
  async createOAuthUser(input: CreateOAuthUserInput) {
    try {
      return await this.prisma.user.create({ data: input });
    } catch (error) {
      if (PrismaErrorUtil.isUniqueConstraintViolation(error, 'providerId')) {
        const existing = await this.findBySocialIdentity(
          input.provider,
          input.providerId,
        );
        if (existing) return existing;
      }
      throw this.mapUniqueConstraintError(error);
    }
  }

  // 소셜 계정의 신원 조회. AuthService 내부용이라 findByEmail처럼 password를 포함해 반환함.
  findBySocialIdentity(provider: Provider, providerId: string) {
    return this.prisma.user.findUnique({
      where: { provider_providerId: { provider, providerId } },
    });
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: UserResponseSelect,
    });

    if (!user) {
      throw new NotFoundException('해당 유저를 찾을 수 없습니다.');
    }

    return user;
  }

  // refresh token처럼 DB를 거치지 않고 발급된 토큰의 주인이 아직 있는지 확인한다.
  async exists(id: number): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true },
    });
    return user !== null;
  }

  // 로그인 검증(비밀번호 해시 비교)을 위해 password를 포함해서 조회함.
  // AuthService 내부용이며 이 메서드의 반환값을 그대로 컨트롤러 응답으로 내보내면 안 됨.
  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    const user = await this.findOne(id);

    // 소셜 계정에 비밀번호를 심으면 로컬 로그인 경로가 열린다. 그건 별도 기능("소셜
    // 계정에 로컬 로그인 추가", 이메일 필수)으로 설계해야 하므로 지금은 막는다.
    // 이메일은 신원이 아니라 연락처라서 소셜 계정도 바꿀 수 있다.
    if (
      user.provider !== Provider.LOCAL &&
      updateUserDto.password !== undefined
    ) {
      throw new BadRequestException(
        '소셜 로그인 계정은 비밀번호를 설정할 수 없습니다.',
      );
    }

    const data = updateUserDto.password
      ? {
          ...updateUserDto,
          password: await bcrypt.hash(
            updateUserDto.password,
            PASSWORD_SALT_ROUNDS,
          ),
        }
      : updateUserDto;

    try {
      return await this.prisma.user.update({
        where: { id },
        data,
        select: UserResponseSelect,
      });
    } catch (error) {
      throw this.mapUniqueConstraintError(error);
    }
  }

  async remove(id: number) {
    await this.findOne(id);

    return this.prisma.user.delete({
      where: { id },
      select: UserResponseSelect,
    });
  }

  private mapUniqueConstraintError(error: unknown) {
    if (PrismaErrorUtil.isUniqueConstraintViolation(error, 'email')) {
      return new ConflictException('이미 가입된 이메일입니다.');
    }

    return error;
  }
}
