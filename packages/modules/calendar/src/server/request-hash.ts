import { createHash } from 'node:crypto';

interface CalendarConnectionCreateHashFieldsInput {
  readonly code: string;
  readonly label: string;
  readonly providerKey: string;
  readonly providerCalendarKey: string;
  readonly credentialReference: string;
  readonly resourceReference: string;
  readonly direction: string;
  readonly timezone: string;
  readonly stalenessThresholdSeconds: number;
}

export function calendarOperationHash(
  action: string,
  fields: readonly unknown[]
): string {
  return createHash('sha256')
    .update(JSON.stringify([action, ...fields]), 'utf8')
    .digest('hex');
}

export function calendarConnectionCreateHashFields(
  input: CalendarConnectionCreateHashFieldsInput
): readonly unknown[] {
  return [
    input.code,
    input.label,
    input.providerKey,
    input.providerCalendarKey,
    input.credentialReference,
    input.resourceReference,
    input.direction,
    input.timezone,
    input.stalenessThresholdSeconds
  ];
}
