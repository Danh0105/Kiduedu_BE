import { Controller, Post, Body } from '@nestjs/common';
import { OpenaiService } from './openai.service';
import { ChatMessageDto } from './dto/chat-message.dto';

@Controller('chat')
export class OpenaiController {
  constructor(private readonly openaiService: OpenaiService) {}

  @Post()
  async chat(@Body() body: ChatMessageDto) {
    return { reply: await this.openaiService.chatWithGPT(body.message) };
  }
}
