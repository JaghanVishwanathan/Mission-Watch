#!/usr/bin/env node
// Prints the hash of a secret admin path, for ADMIN_PATH_HASH in
// src/app/features/admin/admin-hash.ts. The path itself is never stored in the repo.
//   npm run admin:path -- my-secret-path
import { adminHash } from '../src/app/features/admin/admin-hash.ts';

const path = (process.argv[2] ?? '').replace(/^\/+|\/+$/g, '');
if (!path) {
  console.error('Usage: npm run admin:path -- <secret-path>');
  process.exit(1);
}
console.log(adminHash(path));
