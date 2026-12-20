import { Controller, Get, Param, Put, Body, HttpCode, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { SettingsService } from '../services/setting-email.service';
import { Setting } from '../entities/setting-email.entity';
import { UpsertSettingDto } from '../dto/upsert-setting.dto';

// Holds secrets (e.g. MAIL_PASS): admin only.
@UseGuards(JwtAuthGuard, PermissionGuard)
@Permissions('system.read')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  async findAll(): Promise<Setting[]> {
    return this.settingsService.getAll();
  }

  @Get(':key')
  async findOne(@Param('key') key: string): Promise<{ key: string; value: string | null }> {
    const v = await this.settingsService.get(key);
    return { key, value: v };
  }

  @Put(':key')
  @HttpCode(200)
  async upsert(@Param('key') key: string, @Body() body: UpsertSettingDto): Promise<Setting> {
    // You may want to validate keys allowed
    return this.settingsService.set(key, body.value);
  }
}
