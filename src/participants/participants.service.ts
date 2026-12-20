import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, IsNull, Not, Repository } from 'typeorm';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { Participant } from './participant.entity';
import { v4 as uuidv4 } from 'uuid';
import { EmailQueueService } from 'src/email/email.queue.service';
import { CreateParticipantDto } from './dto/create-participant.dto';
import type { ParticipantImportRow } from './dto/participant-import-row';

/** Ô Excel → chuỗi đã trim (null nếu trống), giữ cách xử lý cũ `x ? x.toString().trim() : null`. */
function cellText(value: unknown): string | null {
  if (value === null || value === undefined || value === '' || value === 0 || value === false) {
    return null;
  }
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toString().trim();
  return JSON.stringify(value).trim();
}
@Injectable()
export class ParticipantsService {
  constructor(
    @InjectRepository(Participant)
    private readonly repo: Repository<Participant>,
    private readonly emailQueueService: EmailQueueService,
  ) {}
  async createOne(dto: CreateParticipantDto) {
    console.log(dto);

    const participant = this.repo.create({
      fullName: dto.fullName.trim(),
      position: dto.position ? dto.position.trim() : null,
      qrCode: uuidv4(),
      guestType: 'khachmoi',
    });

    await this.repo.save(participant);

    // 👉 TRẢ QR + DATA
    return {
      id: participant.id,
      fullName: participant.fullName,
      qrCode: participant.qrCode,
    };
  }

  async getRemaining() {
    return this.repo.find({
      where: { isWinner: false, guestType: Not('khachmoi') },
      order: { id: 'ASC' },
    });
  }

  async spin() {
    return this.repo.manager.transaction(async (manager) => {
      const participants = await manager.find(Participant, {
        where: { isWinner: false },
        lock: { mode: 'pessimistic_write' },
      });

      if (participants.length === 0) {
        throw new BadRequestException('Không còn người để quay');
      }

      const winner = participants[Math.floor(Math.random() * participants.length)];

      winner.isWinner = true;
      await manager.save(winner);

      const remaining = await manager.find(Participant, {
        where: { isWinner: false },
      });

      return { winner, remaining };
    });
  }

  async markAsWinner(participantId: number) {
    return this.repo.update({ id: participantId }, { isWinner: true });
  }

  async reset() {
    await this.repo.update({}, { isWinner: false });
    return this.getRemaining();
  }

  async importFromFile(rows: ParticipantImportRow[]) {
    const entities: Participant[] = [];

    for (const row of rows) {
      const fullName = cellText(row.fullName);
      const rawEmail = cellText(row.email);
      if (fullName === null || rawEmail === null) continue;

      const email = rawEmail.toLowerCase();

      const exists = await this.repo.findOne({ where: { email } });
      if (exists) continue;

      entities.push(
        this.repo.create({
          fullName,
          email,
          qrCode: uuidv4(),
          department: cellText(row.department),
          position: cellText(row.position),
          guestType: cellText(row.guestType),
        }),
      );
    }

    if (!entities.length) {
      throw new BadRequestException('Không có dữ liệu hợp lệ');
    }

    await this.repo.save(entities);
    return this.getRemaining();
  }
  async checkInByQr(qrCode: string) {
    if (typeof qrCode !== 'string' || !qrCode.trim()) {
      throw new BadRequestException('QR không hợp lệ');
    }

    const participant = await this.repo.findOne({ where: { qrCode } });

    if (!participant) {
      throw new BadRequestException('QR không hợp lệ');
    }

    if (participant.isCheckedIn && participant.avatar) {
      throw new BadRequestException('Đã check-in trước đó');
    }

    return { id: participant.id, fullName: participant.fullName, isCheckedIn: false };
  }

  async completeCheckIn(id: number, qrCode: string, photo?: Buffer) {
    if (
      !photo ||
      photo.length < 5 ||
      !photo.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
      !photo.subarray(-2).equals(Buffer.from([0xff, 0xd9]))
    ) {
      throw new BadRequestException('Vui lòng chụp và xác nhận ảnh JPEG');
    }

    const participant = await this.checkInByQr(qrCode);
    if (participant.id !== id) {
      throw new BadRequestException('QR không hợp lệ');
    }

    const filename = `checkin_${uuidv4()}.jpg`;
    const directory = join(process.cwd(), 'public', 'uploads', 'checkin');
    const path = join(directory, filename);
    const avatar = `/uploads/checkin/${filename}`;
    const checkedInAt = new Date();

    await mkdir(directory, { recursive: true });
    try {
      await writeFile(path, photo);
      const result = await this.repo.update(
        [{ id, qrCode, isCheckedIn: false }, { id, qrCode, avatar: IsNull() }, { id, qrCode, avatar: '' }],
        { avatar, isCheckedIn: true, checkedInAt },
      );
      if (result.affected !== 1) {
        throw new BadRequestException('Đã check-in trước đó');
      }
    } catch (error) {
      await unlink(path).catch(() => undefined);
      throw error;
    }

    return { avatar, isCheckedIn: true, checkedInAt };
  }

  async sendInviteEmail(participantId: number) {
    const participant = await this.repo.findOne({
      where: { id: participantId },
    });

    if (!participant) {
      throw new BadRequestException('Không tìm thấy khách');
    }

    await this.emailQueueService.addYepInvitationJob({
      email: participant.email,
      fullName: participant.fullName,
      qrCode: participant.qrCode,
    });

    return { message: 'Đã đưa email vào queue gửi' };
  }

  async sendInviteEmailToAll() {
    const participants = await this.repo.find();

    for (const p of participants) {
      await this.emailQueueService.addYepInvitationJob({
        email: p.email,
        fullName: p.fullName,
        qrCode: p.qrCode,
      });
    }

    return {
      sent: participants.length,
    };
  }

  async sendInviteEmailToAllIchi() {
    const participants = await this.repo.find({
      where: {
        guestType: 'ctv',
      },
    });

    for (const p of participants) {
      await this.emailQueueService.addYepInvitationJob({
        email: p.email,
        fullName: p.fullName,
        qrCode: p.qrCode,
      });
    }

    return {
      sent: participants.length,
    };
  }
  async sendInviteEmailToAllGate() {
    const participants = await this.repo.find({
      where: {
        guestType: 'ctv',
      },
    });

    for (const p of participants) {
      await this.emailQueueService.addYepInvitationJob({
        email: p.email,
        fullName: p.fullName,
        qrCode: p.qrCode,
      });
    }

    return {
      sent: participants.length,
    };
  }
  async getCheckedIn() {
    return this.repo.find({
      where: { isCheckedIn: true, avatar: And(Not(IsNull()), Not('')) },
      order: { checkedInAt: 'DESC' },
    });
  }
}
