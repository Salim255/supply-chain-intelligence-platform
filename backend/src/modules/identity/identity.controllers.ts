import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentAuth, RequirePermissions, Tenant } from '../../common/auth/decorators';
import { Permission } from '../../common/auth/permissions';
import type { AuthContext, TenantContext } from '../../common/auth/request-context';
import { ProfileService, RolesService } from './application/profile-and-roles.service';
import { UsersService } from './application/users.service';
import {
  AssignRolesDto,
  CreateUserDto,
  ResetPasswordDto,
  UpdateMembershipStatusDto,
  UpdatePreferencesDto,
  UpdateProfileDto,
  UpdateUserStatusDto,
  UserListQueryDto,
} from './identity.dto';

@ApiTags('Users')
@Controller('users')
@RequirePermissions(Permission.UsersManage)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List members of the active organization' })
  list(@Tenant() ctx: TenantContext, @Query() query: UserListQueryDto) {
    return this.users.list(ctx, query);
  }

  @Post()
  @ApiOperation({ summary: 'Create a user account (or add an existing account) with roles' })
  create(@Tenant() ctx: TenantContext, @Body() dto: CreateUserDto) {
    return this.users.create(ctx, dto);
  }

  @Get(':id')
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(ctx, id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Activate or disable the user account' })
  setStatus(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.users.updateAccountStatus(ctx, id, dto.status);
  }

  @Patch(':id/membership')
  @ApiOperation({ summary: 'Activate or deactivate the membership in the active organization' })
  setMembership(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMembershipStatusDto,
  ) {
    return this.users.updateMembershipStatus(ctx, id, dto.status);
  }

  @Put(':id/roles')
  @ApiOperation({ summary: 'Replace the roles of a member' })
  assignRoles(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRolesDto,
  ) {
    return this.users.assignRoles(ctx, id, dto.roleCodes);
  }

  @Post(':id/reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a new password for a member and revoke their sessions' })
  async resetPassword(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetPasswordDto,
  ): Promise<void> {
    await this.users.resetPassword(ctx, id, dto.newPassword);
  }
}

@ApiTags('Roles and permissions')
@Controller()
@RequirePermissions(Permission.RolesRead)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('roles')
  @ApiOperation({ summary: 'Roles available in the active organization with their permissions' })
  list(@Tenant() ctx: TenantContext) {
    return this.roles.list(ctx);
  }

  @Get('permissions')
  @ApiOperation({ summary: 'Permission catalogue' })
  permissions() {
    return this.roles.permissions();
  }
}

@ApiTags('Profile')
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  get(@CurrentAuth() ctx: AuthContext) {
    return this.profile.get(ctx);
  }

  @Patch()
  update(@CurrentAuth() ctx: AuthContext, @Body() dto: UpdateProfileDto) {
    return this.profile.updateProfile(ctx, dto);
  }

  @Patch('preferences')
  updatePreferences(@CurrentAuth() ctx: AuthContext, @Body() dto: UpdatePreferencesDto) {
    return this.profile.updatePreferences(ctx, dto);
  }
}
