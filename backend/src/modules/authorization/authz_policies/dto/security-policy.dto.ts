import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString, Matches } from 'class-validator';

export class UpdateSecurityPolicyDto {
  @ApiProperty({ example: ['organization_administrator'], description: 'Roles whose members must use MFA' })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Matches(/^[a-z][a-z0-9_]{1,63}$/, { each: true })
  mfaRequiredRoleCodes: string[];
}
