import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CheckinRedirectQueryDto } from './dto/checkin.dto';

@Controller()
export class CheckinController {
  @Get('checkin')
  redirectCheckin(@Query() query: CheckinRedirectQueryDto, @Res() res: Response) {
    const { code } = query;
    const targetUrl =
      'https://www.kidoedu.edu.vn/checkin' + (code ? `?code=${encodeURIComponent(code)}` : '');

    return res.redirect(301, targetUrl);
  }
}
