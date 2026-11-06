import { Controller, Post, Body, Get, Param } from '@nestjs/common';
import { InventoryIssueService } from './inventory-issue.service';
import { CreateIssueDto } from './dto/create-issue.dto';

@Controller('inventory-issues')
export class InventoryIssueController {

    constructor(
        private readonly issueService: InventoryIssueService,
    ) { }

    @Post()
    create(@Body() dto: CreateIssueDto) {
        return this.issueService.createIssue(dto);
    }

    @Get()
    findAll() {
        return this.issueService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: number) {
        return this.issueService.findOne(id);
    }
}