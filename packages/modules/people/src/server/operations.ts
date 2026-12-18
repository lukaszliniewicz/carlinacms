import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import { localizedRecordOperationRegistrations } from '@carlinacms/sveltekit/server/records';
import { peopleOperationIds } from '../definition';
import {
  createTeamMember,
  createTeamTranslation,
  deleteTeamMember,
  getTeamMember,
  listTeamMembers,
  peopleRecordStore,
  reorderTeamMembers,
  saveTeamMember
} from './service';

export interface PeopleOperationContract {
  'people.list': {
    input: { locale?: string };
    result: Awaited<ReturnType<typeof listTeamMembers>>;
  };
  'people.read': {
    input: { id: string };
    result: Awaited<ReturnType<typeof getTeamMember>>;
  };
  'people.create': {
    input: { input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof createTeamMember>>;
  };
  'people.translate': {
    input: {
      sourceId: string;
      input: { locale: string; sourceLockVersion: number };
    };
    result: Awaited<ReturnType<typeof createTeamTranslation>>;
  };
  'people.update': {
    input: { id: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof saveTeamMember>>;
  };
  'people.publish': {
    input: { id: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof saveTeamMember>>;
  };
  'people.remove': {
    input: { id: string; lockVersion: number };
    result: Awaited<ReturnType<typeof deleteTeamMember>>;
  };
  'people.reorder': {
    input: {
      locale: string;
      items: Array<{ id: string; lockVersion: number }>;
    };
    result: Awaited<ReturnType<typeof reorderTeamMembers>>;
  };
}

/**
 * The People operation handlers.
 *
 * The store owns the authority; the engine builds the same eight handlers for
 * every localized record module, including the staff/API actor mapping and the
 * frontend editor's admin audit surface. The translation payload keeps the
 * Team adapter's `member` key.
 */
export const peopleOperationRegistrations: readonly OperationRegistration[] =
  localizedRecordOperationRegistrations(peopleRecordStore, {
    ids: peopleOperationIds,
    translateResult: ({ record, sourceLockVersion }) => ({
      member: record,
      sourceLockVersion
    })
  });
