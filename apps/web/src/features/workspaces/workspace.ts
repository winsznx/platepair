import { db, newId, nowIso } from '../../storage/db';

export type Role = 'owner' | 'technician' | 'reviewer';

export interface LocalWorkspace {
  id: string;
  name: string;
  role: Role;
  ownerUid: string;
  retentionDays: number;
  createdAt: string;
  shared: boolean;
  isDemo: boolean;
}

const key = (uid: string): string => `workspaces:${uid}`;

export async function listWorkspaces(uid: string): Promise<LocalWorkspace[]> {
  return ((await db.settings.get(key(uid)))?.value as LocalWorkspace[] | undefined) ?? [];
}

export async function saveWorkspace(uid: string, workspace: LocalWorkspace): Promise<void> {
  const all = await listWorkspaces(uid);
  await db.settings.put({ key: key(uid), value: [...all.filter((w) => w.id !== workspace.id), workspace] });
}

export async function removeWorkspace(uid: string, workspaceId: string): Promise<void> {
  const all = await listWorkspaces(uid);
  await db.settings.put({ key: key(uid), value: all.filter((w) => w.id !== workspaceId) });
}

export async function createLocalWorkspace(uid: string, name: string, isDemo = false): Promise<LocalWorkspace> {
  const workspace: LocalWorkspace = {
    id: newId(),
    name: name.trim().slice(0, 80) || 'My workspace',
    role: 'owner',
    ownerUid: uid,
    retentionDays: 90,
    createdAt: nowIso(),
    shared: false,
    isDemo,
  };
  await saveWorkspace(uid, workspace);
  return workspace;
}

export function canCapture(role: Role): boolean {
  return role === 'owner' || role === 'technician';
}

export function canReview(role: Role): boolean {
  return role === 'owner' || role === 'reviewer';
}
