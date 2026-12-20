import { Controller, Post, Body, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TtsService } from './tts.service';
import { TtsDto } from './dto/tts.dto';

@Controller('tts')
export class TtsController {
  constructor(private readonly ttsService: TtsService) {}

  @Post()
  async tts(@Body() body: TtsDto, @Res() res: Response) {
    const audio = await this.ttsService.speak(body.text);

    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': audio.length,
      'Content-Disposition': 'inline; filename=tts.mp3',
    });

    res.end(audio);
  }
}
