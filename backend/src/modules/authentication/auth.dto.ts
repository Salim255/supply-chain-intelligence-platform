import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@example.test' })
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password: string;

  @ApiPropertyOptional({
    description: 'Keep the session for SESSION_REMEMBER_TTL_SECONDS with a persistent cookie',
  })
  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class ChangePasswordDto {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(256)
  currentPassword: string;

  @ApiProperty({ format: 'password', minLength: 12 })
  @IsString()
  @MaxLength(256)
  newPassword: string;
}

export class SwitchOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  organizationId: string;
}

export interface CurrentUserView {
  user: {
    id: string;
    email: string;
    fullName: string;
    jobTitle: string | null;
    phone: string | null;
    lastLoginAt: string | null;
  };
  organizations: Array<{ id: string; code: string; name: string; baseCurrency: string; roles: string[] }>;
  activeOrganization: {
    id: string;
    code: string;
    name: string;
    baseCurrency: string;
    isSynthetic: boolean;
  } | null;
  permissions: string[];
  preferences: { theme: 'light' | 'dark' | 'system'; pageSize: number };
  session: { expiresAt: string; remember: boolean };
}
