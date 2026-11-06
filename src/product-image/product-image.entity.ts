import { Product } from 'src/products/entities/product.entity';
import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    Index,
} from 'typeorm';

@Entity('product_images')
@Index(['productId'])
export class ProductImage {
    @PrimaryGeneratedColumn({ name: 'image_id' })
    imageId: number;

    @Column({
        name: 'image_url',
        type: 'varchar',
        length: 255,
    })
    imageUrl: string;

    @Column({
        name: 'alt_text',
        type: 'varchar',
        length: 255,
        nullable: true,
    })
    altText: string;

    @Column({
        name: 'is_primary',
        type: 'boolean',
        default: false,
    })
    isPrimary: boolean;

    @Column({
        name: 'product_id',
        nullable: true,
    })
    productId: number;

    @ManyToOne(() => Product, (product) => product.images, {
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'product_id' })
    product: Product;

    @Column({
        name: 'public_id',
        type: 'varchar',
        nullable: true,
    })
    publicId: string;

    @Column({
        name: 'sort_order',
        type: 'int',
        default: 0,
    })
    sortOrder: number;
}