import {
    Injectable,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { Supplier } from './supplier.entity';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';


@Injectable()
export class SupplierService {
    constructor(
        @InjectRepository(Supplier)
        private readonly supplierRepository: Repository<Supplier>,
    ) { }

    // ================= CREATE =================
    async create(dto: CreateSupplierDto) {
        // check trùng email (optional)
        if (dto.email) {
            const existed = await this.supplierRepository.findOne({
                where: { email: dto.email },
            });

            if (existed) {
                throw new BadRequestException('Email already exists');
            }
        }

        const supplier = this.supplierRepository.create(dto);
        return this.supplierRepository.save(supplier);
    }

    // ================= FIND ALL =================
    async findAll(query?: {
        keyword?: string;
        page?: number;
        limit?: number;
    }) {
        const page = Number(query?.page || 1);
        const limit = Number(query?.limit || 10);
        const skip = (page - 1) * limit;

        const where = query?.keyword
            ? [
                { supplierName: ILike(`%${query.keyword}%`) },
                { phone: ILike(`%${query.keyword}%`) },
                { email: ILike(`%${query.keyword}%`) },
            ]
            : {};

        const [data, total] = await this.supplierRepository.findAndCount({
            where,
            order: { createdAt: 'DESC' },
            skip,
            take: limit,
        });

        return {
            data,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        };
    }

    // ================= FIND ONE =================
    async findOne(id: number) {
        const supplier = await this.supplierRepository.findOne({
            where: { supplierId: id },
        });

        if (!supplier) {
            throw new NotFoundException('Supplier not found');
        }

        return supplier;
    }

    // ================= UPDATE =================
    async update(id: number, dto: UpdateSupplierDto) {
        const supplier = await this.findOne(id);

        // check email trùng
        if (dto.email && dto.email !== supplier.email) {
            const existed = await this.supplierRepository.findOne({
                where: { email: dto.email },
            });

            if (existed) {
                throw new BadRequestException('Email already exists');
            }
        }

        Object.assign(supplier, dto);

        return this.supplierRepository.save(supplier);
    }

    // ================= DELETE =================
    async remove(id: number) {
        const supplier = await this.findOne(id);

        await this.supplierRepository.remove(supplier);

        return {
            message: 'Supplier deleted successfully',
        };
    }
}