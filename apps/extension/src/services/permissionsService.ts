export type OptionalPermission = 'scripting' | 'bookmarks';

const OPTIONAL_PERMISSIONS: OptionalPermission[] = ['scripting', 'bookmarks'];

function validateOptionalPermissions(
  permissions: OptionalPermission[],
): OptionalPermission[] {
  const uniquePermissions = [...new Set(permissions)];
  for (const permission of uniquePermissions) {
    if (!OPTIONAL_PERMISSIONS.includes(permission)) {
      throw new TypeError(`Unsupported optional permission: ${permission}`);
    }
  }
  return uniquePermissions;
}

function getUniqueOriginPatterns(inputs: Array<string | URL>): string[] {
  return [...new Set(inputs.map(getOriginPermissionPattern))];
}

export function getOriginPermissionPattern(input: string | URL): string {
  const url = input instanceof URL ? input : new URL(input);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError(`Unsupported host permission scheme: ${url.protocol}`);
  }
  return `${url.protocol}//${url.hostname}/*`;
}

export async function hasOptionalPermission(
  permission: OptionalPermission,
): Promise<boolean> {
  return chrome.permissions.contains({
    permissions: validateOptionalPermissions([permission]),
  });
}

export async function requestOptionalPermission(
  permission: OptionalPermission,
): Promise<boolean> {
  return chrome.permissions.request({
    permissions: validateOptionalPermissions([permission]),
  });
}

export async function hasOriginPermission(input: string | URL): Promise<boolean> {
  return chrome.permissions.contains({
    origins: [getOriginPermissionPattern(input)],
  });
}

export async function requestOriginPermission(input: string | URL): Promise<boolean> {
  return chrome.permissions.request({
    origins: [getOriginPermissionPattern(input)],
  });
}

export async function hasCollectionPermissions(
  inputs: Array<string | URL>,
  permissions: OptionalPermission[] = ['scripting'],
): Promise<boolean> {
  return chrome.permissions.contains({
    permissions: validateOptionalPermissions(permissions),
    origins: getUniqueOriginPatterns(inputs),
  });
}

export async function requestCollectionPermissions(
  inputs: Array<string | URL>,
  permissions: OptionalPermission[] = ['scripting'],
): Promise<boolean> {
  return chrome.permissions.request({
    permissions: validateOptionalPermissions(permissions),
    origins: getUniqueOriginPatterns(inputs),
  });
}
