import { ItemRequest, MANDATORY_IT_RECIPIENTS } from '../types';

export interface EmailDraft {
  triggerStage: 'inventory_check' | 'done';
  recipients: string[];
  subject: string;
  body: string;
}

export function getDisplayItemName(req: Pick<ItemRequest, 'itemRequest' | 'itemRequestOther'>): string {
  if (req.itemRequest === 'Others' && req.itemRequestOther.trim()) {
    return `Others (${req.itemRequestOther.trim()})`;
  }
  return req.itemRequest;
}

export function formatReadableDate(dateStr: string): string {
  if (!dateStr) return 'Not specified';
  const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${month}/${day}/${year}`;
}

export function formatReadableDateTime(dateTimeStr: string): string {
  if (!dateTimeStr) return 'Not specified';
  const parsed = new Date(dateTimeStr);
  if (Number.isNaN(parsed.getTime())) return dateTimeStr;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const year = parsed.getFullYear();
  const time = parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${month}/${day}/${year}, ${time}`;
}

export function buildInventoryCheckEmail(
  req: ItemRequest,
  overrides?: { itDirected?: string }
): EmailDraft {
  const itemDisplay = getDisplayItemName(req);
  const adviser =
    overrides?.itDirected?.trim() ||
    req.itDirected.trim() ||
    req.checkedByIt.trim() ||
    'IT Admin';

  const subject = `Item Request - ${req.employeeName} - ${itemDisplay}`;
  const body = [
    'Hi IT Team,',
    '',
    'Please process the Item Request',
    '',
    `ITEM Request: ${itemDisplay} (Qty: ${req.quantity})`,
    `Date Needed: ${formatReadableDate(req.dateNeeded)}`,
    '',
    'Request Details:',
    req.requestDetails,
    '',
    `Check and advise by IT: ${adviser}`,
  ].join('\n');

  return {
    triggerStage: 'inventory_check',
    recipients: [...MANDATORY_IT_RECIPIENTS],
    subject,
    body,
  };
}

export function buildDoneDeploymentEmail(
  req: ItemRequest,
  overrides?: {
    taskDoneBy?: string;
    deploymentComments?: string;
    dateTaskDone?: string;
  }
): EmailDraft {
  const itemDisplay = getDisplayItemName(req);
  const doneBy = overrides?.taskDoneBy?.trim() || req.taskDoneBy.trim() || 'IT Team';
  const notes = overrides?.deploymentComments?.trim() || req.deploymentComments.trim() || 'None';
  const doneDate = formatReadableDateTime(
    overrides?.dateTaskDone?.trim() || req.dateTaskDone.trim() || new Date().toISOString()
  );

  const recipients = Array.from(
    new Set([...MANDATORY_IT_RECIPIENTS, req.employeeEmail.trim()])
  );

  const subject = `DONE Deployment Item Request - ${req.employeeName} - `;
  const body = [
    'Hi Sir and Ma\'am,',
    '',
    'I am writing to inform you that we have already completed your item request.',
    '_______________________________________________',
    `Item Request Details: ${itemDisplay} (Qty: ${req.quantity})`,
    `Date needed: ${formatReadableDate(req.dateNeeded)}`,
    'Details:',
    req.requestDetails,
    '',
    'Task IT done by:',
    doneBy,
    '',
    'Comments and notes:',
    notes,
    '',
    'Date Done:',
    doneDate,
  ].join('\n');

  return {
    triggerStage: 'done',
    recipients,
    subject,
    body,
  };
}
