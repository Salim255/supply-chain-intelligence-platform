import { Global, Module } from '@nestjs/common';
import { Argon2PasswordHasher, PASSWORD_HASHER } from './application/password-hasher';
import { ProfileService, RolesService } from './application/profile-and-roles.service';
import { UsersService } from './application/users.service';
import { ProfileController, RolesController, UsersController } from './identity.controllers';

@Global()
@Module({
  controllers: [UsersController, RolesController, ProfileController],
  providers: [
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    UsersService,
    RolesService,
    ProfileService,
  ],
  exports: [PASSWORD_HASHER, UsersService],
})
export class IdentityModule {}
