import type { JwtPayload } from '../auth/types';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiCreatedResponseDto,
  ApiErrorResponse,
  ApiIdParam,
  ApiResponseDto,
  ApiUnauthorizedResponse,
  ApiVoidResponseDto,
} from '../common';
import { ApiAccessCookieAuth, CurrentUser } from '../auth/decorators';
import { AccessTokenGuard } from '../auth/guards';
import { CustomBookNoteTemplateService } from './custom-book-note-template.service';
import { CustomBookNoteTemplateResponseDto } from './dto/custom-book-note-template-response.dto';
import {
  CreateCustomBookNoteTemplateDto,
  UpdateCustomBookNoteTemplateDto,
} from './dto/save-custom-book-note-template.dto';

const ID_PARAM_DESCRIPTION = '내 템플릿 ID';
const NOT_FOUND_DESCRIPTION =
  '템플릿이 없거나, 본인 것이 아니거나, 이미 삭제됨';

// 기본 템플릿(GET /book-note/templates)과 달리 전부 로그인이 필요해 컨트롤러를 나눴다.
@ApiTags('BookNote')
@ApiAccessCookieAuth()
@UseGuards(AccessTokenGuard)
@Controller('book-note/custom-templates')
export class CustomBookNoteTemplateController {
  constructor(
    private readonly customBookNoteTemplateService: CustomBookNoteTemplateService,
  ) {}

  @Get()
  @ApiOperation({
    summary: '내 노트 템플릿 목록',
    description: '만든 순서다. 삭제한 템플릿은 나오지 않는다.',
  })
  @ApiResponseDto(CustomBookNoteTemplateResponseDto, { isArray: true })
  @ApiUnauthorizedResponse()
  findAll(@CurrentUser() user: JwtPayload) {
    return this.customBookNoteTemplateService.findAll(user.sub);
  }

  @Post()
  @ApiOperation({ summary: '내 노트 템플릿 생성' })
  @ApiCreatedResponseDto(CustomBookNoteTemplateResponseDto)
  @ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    '이름·설명·섹션의 글자 수가 범위 밖이거나 섹션이 1~10개가 아님',
  )
  @ApiErrorResponse(
    HttpStatus.UNAUTHORIZED,
    'access_token 쿠키가 없거나 만료됨, 또는 탈퇴한 계정',
  )
  @ApiErrorResponse(HttpStatus.CONFLICT, '템플릿이 이미 20개임')
  create(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateCustomBookNoteTemplateDto,
  ) {
    return this.customBookNoteTemplateService.create(user.sub, dto);
  }

  @Put(':id')
  @ApiOperation({
    summary: '내 노트 템플릿 수정 (전체 교체)',
    description:
      '이 템플릿으로 쓴 기존 노트에도 반영된다. 보내지 않은 섹션은 템플릿에서 빠지고, 이미 내용을 쓴 노트에만 남는다.',
  })
  @ApiIdParam('id', ID_PARAM_DESCRIPTION, {
    badRequest:
      '글자 수나 섹션 수가 범위 밖, 또는 섹션 key가 이 템플릿의 것이 아니거나 중복됨',
  })
  @ApiResponseDto(CustomBookNoteTemplateResponseDto)
  @ApiUnauthorizedResponse()
  @ApiErrorResponse(HttpStatus.NOT_FOUND, NOT_FOUND_DESCRIPTION)
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCustomBookNoteTemplateDto,
  ) {
    return this.customBookNoteTemplateService.update(user.sub, id, dto);
  }

  @Delete(':id')
  @ApiOperation({
    summary: '내 노트 템플릿 삭제',
    description:
      '목록에서만 사라진다. 이미 쓴 노트는 계속 보고 고칠 수 있지만, 새 노트에는 쓸 수 없다.',
  })
  @ApiIdParam('id', ID_PARAM_DESCRIPTION)
  @ApiVoidResponseDto()
  @ApiUnauthorizedResponse()
  @ApiErrorResponse(HttpStatus.NOT_FOUND, NOT_FOUND_DESCRIPTION)
  remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.customBookNoteTemplateService.remove(user.sub, id);
  }
}
