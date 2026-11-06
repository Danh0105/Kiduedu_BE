import {
    Controller,
    Get,
    Post,
    Body,
    Param,
    Patch,
    Delete,
} from '@nestjs/common';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { SupplierService } from './supplier.service';
import { UpdateSupplierDto } from './dto/update-supplier.dto';


@Controller('suppliers')
export class SupplierController {
    constructor(private readonly supplierService: SupplierService) { }

    @Post()
    create(@Body() dto: CreateSupplierDto) {
        return this.supplierService.create(dto);
    }

    @Get()
    findAll() {
        return this.supplierService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: string) {
        return this.supplierService.findOne(Number(id));
    }

    @Patch(':id')
    update(
        @Param('id') id: string,
        @Body() dto: UpdateSupplierDto,
    ) {
        return this.supplierService.update(Number(id), dto);
    }

    @Delete(':id')
    remove(@Param('id') id: string) {
        return this.supplierService.remove(Number(id));
    }
}