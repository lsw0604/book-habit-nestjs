import { CustomDecorator, SetMetadata } from '@nestjs/common';

export const RESPONSE_MESSAGE_METADATA_KEY = 'apiResponse';

export const ResponseMessage = (message: string): CustomDecorator =>
  SetMetadata(RESPONSE_MESSAGE_METADATA_KEY, { message });
