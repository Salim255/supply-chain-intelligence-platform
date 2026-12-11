import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Relation,
  UpdateDateColumn,
} from 'typeorm';

export type CatalogStatus = 'active' | 'archived';

@Entity('units_of_measure')
export class UnitOfMeasureEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column()
  code: string;

  @Column()
  name: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('product_categories')
export class ProductCategoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  description: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('products')
export class ProductEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column({ type: 'uuid', nullable: true })
  categoryId: string | null;

  @ManyToOne(() => ProductCategoryEntity, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'category_id' })
  category?: Relation<ProductCategoryEntity> | null;

  @Column()
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', nullable: true })
  brand: string | null;

  @Column()
  status: CatalogStatus;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => ProductVariantEntity, (v) => v.product)
  variants?: Relation<ProductVariantEntity>[];
}

@Entity('product_variants')
export class ProductVariantEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid')
  productId: string;

  @ManyToOne(() => ProductEntity, (p) => p.variants, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'product_id' })
  product?: Relation<ProductEntity>;

  @Column()
  sku: string;

  @Column()
  name: string;

  @Column('uuid')
  unitOfMeasureId: string;

  @ManyToOne(() => UnitOfMeasureEntity, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'unit_of_measure_id' })
  unitOfMeasure?: Relation<UnitOfMeasureEntity>;

  @Column({ type: 'varchar', nullable: true })
  barcode: string | null;

  @Column({ type: 'jsonb' })
  attributes: Record<string, string>;

  @Column()
  status: CatalogStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
