import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type WarehouseStatus = 'active' | 'archived';
export type LocationType = 'zone' | 'aisle' | 'rack' | 'shelf' | 'bin' | 'area';
export const LOCATION_TYPES: LocationType[] = ['zone', 'aisle', 'rack', 'shelf', 'bin', 'area'];

@Entity('warehouses')
export class WarehouseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column()
  code: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  addressLine1: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  postalCode: string | null;

  @Column({ type: 'char', length: 2, nullable: true })
  countryCode: string | null;

  @Column()
  status: WarehouseStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('storage_locations')
export class StorageLocationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid')
  warehouseId: string;

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column()
  code: string;

  @Column()
  name: string;

  @Column()
  locationType: LocationType;

  @Column()
  status: WarehouseStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
