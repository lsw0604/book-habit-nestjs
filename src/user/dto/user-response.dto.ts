import { ApiProperty } from '@nestjs/swagger';
import { Gender, Provider } from '@prisma/client';

export class UserResponseDto {
  @ApiProperty({ description: '유저 ID', example: 1 })
  id: number;

  @ApiProperty({
    description: '이메일(연락처). 이메일을 받지 못한 소셜 계정은 null',
    nullable: true,
    type: String,
    example: 'user@example.com',
  })
  email: string | null;

  @ApiProperty({
    description: '닉네임',
    nullable: true,
    type: String,
    example: '홍길동',
  })
  name: string | null;

  @ApiProperty({ description: '생년월일', nullable: true, type: Date })
  birthday: Date | null;

  @ApiProperty({ description: '성별', enum: Gender, nullable: true })
  gender: Gender | null;

  @ApiProperty({ description: '가입 경로', enum: Provider })
  provider: Provider;

  @ApiProperty({
    description: '프로필 이미지 URL',
    nullable: true,
    type: String,
  })
  profile: string | null;
}
