# authz_permissions

Owns the permission catalogue (`Permission`, `ALL_PERMISSIONS`) and the system role codes.
The authoritative copy lives in the database (migrations 1 and 5); an integration test
asserts both are identical. Business modules import it through `common/auth/permissions`.

Invariant: adding a permission requires a migration that inserts it and grants it to roles.
