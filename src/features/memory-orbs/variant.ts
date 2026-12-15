import { hashString } from './seed';

const variants = ['nebula', 'ribbon', 'living'] as const;
export type AssignedOrbVariant = typeof variants[number];

/** Keep this namespace and ordering stable for existing diary IDs. */
export function assignedOrbVariant(diaryId: string): AssignedOrbVariant {
  return variants[hashString(`orb-variant:v1:${diaryId}`) % variants.length];
}
