import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type SupplierStatus = 'active' | 'on_hold' | 'archived';

@Entity('suppliers')
export class SupplierEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column()
  code: string;

  @Column()
  name: string;

  @Column()
  status: SupplierStatus;

  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', nullable: true })
  website: string | null;

  @Column({ type: 'varchar', nullable: true })
  addressLine1: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'char', length: 2, nullable: true })
  countryCode: string | null;

  @Column({ type: 'char', length: 3 })
  currency: string;

  @Column()
  paymentTermsDays: number;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('supplier_contacts')
export class SupplierContactEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid')
  supplierId: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  roleTitle: string | null;

  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  @Column()
  isPrimary: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('supplier_products')
export class SupplierProductEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid')
  supplierId: string;

  @Column('uuid')
  productVariantId: string;

  @Column({ type: 'varchar', nullable: true })
  supplierSku: string | null;

  /** NUMERIC(18,4) kept as a string: never converted to a JavaScript number. */
  @Column({ type: 'numeric', precision: 18, scale: 4 })
  purchasePrice: string;

  @Column({ type: 'char', length: 3 })
  currency: string;

  @Column()
  leadTimeDays: number;

  @Column()
  minOrderQuantity: number;

  @Column()
  isPreferred: boolean;

  @Column()
  status: 'active' | 'inactive';

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
