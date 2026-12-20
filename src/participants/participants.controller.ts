import {
  Controller,
  Post,
  Get,
  Body,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import { ParticipantsService } from './participants.service';
import { FileInterceptor } from '@nestjs/platform-express';
import * as XLSX from 'xlsx';
import { CreateParticipantDto } from './dto/create-participant.dto';
import { CheckinDto } from './dto/checkin.dto';
import type { ParticipantImportRow } from './dto/participant-import-row';
@Controller('participants')
export class ParticipantsController {
  constructor(private readonly service: ParticipantsService) {}
  @Post()
  create(@Body() body: CreateParticipantDto) {
    return this.service.createOne(body);
  }

  @Get()
  getRemaining() {
    return this.service.getRemaining();
  }

  @Post('spin')
  spin() {
    return this.service.spin();
  }

  @Post('reset')
  reset() {
    return this.service.reset();
  }
  @Post('import-file')
  @UseInterceptors(FileInterceptor('file'))
  async importFromFile(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Không có file upload');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    const rows = XLSX.utils.sheet_to_json<ParticipantImportRow>(sheet);

    if (!rows.length) {
      throw new BadRequestException('File rỗng');
    }

    return this.service.importFromFile(rows);
  }
  @Patch(':id/winner')
  async setWinner(@Param('id', ParseIntPipe) id: number) {
    await this.service.markAsWinner(id);
    return { success: true };
  }

  @Post('checkin')
  async checkin(@Body() body: CheckinDto) {
    return this.service.checkInByQr(body.qrCode);
  }
  @Post(':id/send-invite')
  async sendInviteEmail(@Param('id', ParseIntPipe) id: number) {
    return this.service.sendInviteEmail(id);
  }
  @Post('send-invite-all')
  async sendInviteToAll() {
    return this.service.sendInviteEmailToAll();
  }
  @Post('send-invite-all-ichi')
  async sendInviteToAllIchi() {
    return this.service.sendInviteEmailToAllIchi();
  }
  @Post('send-invite-all-gate')
  async sendInviteToAllGate() {
    return this.service.sendInviteEmailToAllGate();
  }
  @Get('checked-in')
  getCheckedIn() {
    return this.service.getCheckedIn();
  }
  @Post('checkin/avatar/:id')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadCheckinAvatar(
    @Param('id', ParseIntPipe) id: number,
    @Body('qrCode') qrCode: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.completeCheckIn(id, qrCode, file?.buffer);
  }
}
