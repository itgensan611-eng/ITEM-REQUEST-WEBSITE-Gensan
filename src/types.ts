export type StageId =
  | 'inbox'
  | 'inventory_check'
  | 'pending'
  | 'deployment'
  | 'done';

export type UrgencyLevel = 'Low' | 'Medium' | 'High' | 'Urgent';

export type AdminRole = 'Super Admin' | 'IT Admin' | 'IT Support';

export const ITEM_REQUEST_OPTIONS = [
  'System unit',
  'Monitor',
  'Mouse',
  'Keyboard',
  'VGA cable',
  'LAN cable',
  'HDMI adapter',
  'Others',
] as const;

export const STAGES: { id: StageId; label: string; description: string }[] = [
  { id: 'inbox', label: 'Inbox', description: 'Validate incoming requests' },
  {
    id: 'inventory_check',
    label: 'Inventory check',
    description: 'Verify stock & availability',
  },
  { id: 'pending', label: 'Pending', description: 'Awaiting item restock' },
  {
    id: 'deployment',
    label: 'Deployment',
    description: 'Deliver & set up items',
  },
  { id: 'done', label: 'Done', description: 'Completed requests' },
];

export const MANDATORY_IT_RECIPIENTS = [
  '611networkitgensan@googlegroups.com',
  'kcarriedo@sixelevencenter.com',
  'itgensan@sixeleven.com',
] as const;

export interface ItemRequest {
  id: number;
  ticketCode: string;
  stage: StageId;
  department: string;
  employeeName: string;
  employeeEmail: string;
  itemRequest: string;
  itemRequestOther: string;
  quantity: number;
  requestDetails: string;
  dateNeeded: string;
  checkedByIt: string;
  urgencyLevel: UrgencyLevel | '';
  inboxNote: string;
  itDirected: string;
  inboxProcessedAt: string;
  inventoryAvailable: 'Yes' | 'No' | '';
  dateItemAvailable: string;
  itemDeliveredTo: string;
  inventoryComments: string;
  inventoryCheckedAt: string;
  pendingDateAvailable: string;
  pendingNotes: string;
  itAppointed: string;
  deliveryDate: string;
  checklistContacted: boolean;
  checklistRemovedInventory: boolean;
  checklistDelivered: boolean;
  checklistSetupTransferred: boolean;
  deploymentComments: string;
  dateTaskDone: string;
  taskDoneBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItAdmin {
  id: number;
  username: string;
  fullName: string;
  email: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: string;
}

export interface ItTeamMember {
  id: number;
  fullName: string;
  username: string;
  role: AdminRole;
}

export interface EmailLog {
  id: number;
  requestId: number;
  ticketCode?: string;
  triggerStage: 'inventory_check' | 'done';
  recipients: string;
  subject: string;
  body: string;
  deliveryMethod: 'gmail' | 'smtp' | 'logged';
  status: 'sent' | 'logged' | 'failed';
  errorMessage: string;
  sentBy: string;
  createdAt: string;
}

export interface AuthStatusResponse {
  hasAdmins: boolean;
  authenticated: boolean;
  admin: ItAdmin | null;
  smtpConfigured: boolean;
}
