import {
    Controller,
    Post,
    Body,
    Get,
    Param,
    Req,
    UseGuards,
} from '@nestjs/common';

import { InventoryTransferService } from './inventory-transfer.service';
import { CreateTransferDto } from './dto/create-transfer.dto';
import { RolesGuard } from 'src/auth/roles.guard';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { log } from 'console';

@Controller('inventory-transfers')
export class InventoryTransferController {

    constructor(
        private readonly transferService: InventoryTransferService,
    ) { }

    @UseGuards(JwtAuthGuard, RolesGuard)
    @Post()
    createTransfer(
        @Body() dto: CreateTransferDto,
        @Req() req
    ) {
        return this.transferService.createTransfer(dto, req.user.user_id);
    }

    @Get()
    findAll() {
        return this.transferService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: number) {
        return this.transferService.findOne(id);
    }

    @UseGuards(JwtAuthGuard)
    @Post('receive')
    receiveTransfer(
        @Body() dto: { transferCode: string },
        @Req() req
    ) {
        console.log('Receiving transfer with data:', dto, 'by user:', req.user);
        return this.transferService.receiveTransfer(
            dto.transferCode,
            req.user
        );
    }
}