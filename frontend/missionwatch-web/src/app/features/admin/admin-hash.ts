/**
 * cyrb53, a small 53-bit string hash. The admin address is matched by hash so that it is not
 * written in the code or the published bundle. This only hides the page; what protects it is the
 * GitHub token needed to sign in. The prefix is shared with the owner's other site, so one
 * address works on both. (Also used by scripts/admin-path.mjs.)
 */
export function adminHash(path: string): string {
  const str = 'rocketrealm-admin:' + path;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** Change it with: npm run admin:path -- <new-path> */
export const ADMIN_PATH_HASH = '8120b2f9bdba9';
