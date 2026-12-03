import React, { useState } from 'react';
import {
  ArrowRight,
  CheckSquare,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  buildDoneDeploymentEmail,
  buildInventoryCheckEmail,
  formatReadableDate,
  formatReadableDateTime,
  getDisplayItemName,
  type EmailDraft,
} from '../lib/emailTemplates';
import type {
  ItemRequest,
  ItTeamMember,
  StageId,
  UrgencyLevel,
} from '../types';
import { ConfirmActionModal } from './ConfirmActionModal';

interface CardWorkflowModalProps {
  request: ItemRequest;
  itTeam: ItTeamMember[];
  currentAdminName: string;
  gmailAccessToken: string | null;
  gmailEmail: string | null;
  smtpConfigured: boolean;
  onConnectGmail: () => Promise<void>;
  onGmailExpired: () => void;
  onClose: () => void;
  onUpdated: (updated: ItemRequest, toastMessage?: string) => void;
  onDeleted: (deletedId: number) => void;
}

const STAGE_LABELS: Record<StageId, string> = {
  inbox: 'Inbox',
  inventory_check: 'Inventory check',
  pending: 'Pending',
  deployment: 'Deployment',
  done: 'Done',
};

const MODAL_INPUT =
  'mt-1.5 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25';

export const CardWorkflowModal: React.FC<CardWorkflowModalProps> = ({
  request,
  itTeam,
  currentAdminName,
  gmailAccessToken,
  gmailEmail,
  smtpConfigured,
  onConnectGmail,
  onGmailExpired,
  onClose,
  onUpdated,
  onDeleted,
}) => {
  // Inbox fields
  const [urgencyLevel, setUrgencyLevel] = useState<UrgencyLevel | ''>(
    request.urgencyLevel || ''
  );
  const [inboxNote, setInboxNote] = useState(request.inboxNote || '');
  const [itDirected, setItDirected] = useState(
    request.itDirected || request.checkedByIt || ''
  );

  // Inventory check fields
  const [inventoryAvailable, setInventoryAvailable] = useState<'Yes' | 'No' | ''>(
    request.inventoryAvailable || ''
  );
  const [dateItemAvailable, setDateItemAvailable] = useState(
    request.dateItemAvailable || ''
  );
  const [itemDeliveredTo, setItemDeliveredTo] = useState(
    request.itemDeliveredTo || ''
  );
  const [inventoryComments, setInventoryComments] = useState(
    request.inventoryComments || ''
  );

  // Pending fields
  const [pendingDateAvailable, setPendingDateAvailable] = useState(
    request.pendingDateAvailable || ''
  );
  const [pendingNotes, setPendingNotes] = useState(request.pendingNotes || '');

  // Deployment fields
  const [itAppointed, setItAppointed] = useState(
    request.itAppointed || request.itDirected || ''
  );
  const [deliveryDate, setDeliveryDate] = useState(request.deliveryDate || '');
  const [checklistContacted, setChecklistContacted] = useState(
    request.checklistContacted
  );
  const [checklistRemovedInventory, setChecklistRemovedInventory] = useState(
    request.checklistRemovedInventory
  );
  const [checklistDelivered, setChecklistDelivered] = useState(
    request.checklistDelivered
  );
  const [checklistSetupTransferred, setChecklistSetupTransferred] = useState(
    request.checklistSetupTransferred
  );
  const [deploymentComments, setDeploymentComments] = useState(
    request.deploymentComments || ''
  );
  const [dateTaskDone, setDateTaskDone] = useState(
    request.dateTaskDone || ''
  );
  const [taskDoneBy, setTaskDoneBy] = useState(
    request.taskDoneBy || currentAdminName
  );

  const [saving, setSaving] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [error, setError] = useState('');

  // Confirmation dialogs
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingEmailConfirm, setPendingEmailConfirm] = useState<{
    targetStage: StageId;
    title: string;
    description: string;
    draft: EmailDraft;
  } | null>(null);

  const buildCurrentFieldsPayload = (): Partial<ItemRequest> => ({
    urgencyLevel,
    inboxNote,
    itDirected,
    inventoryAvailable,
    dateItemAvailable,
    itemDeliveredTo,
    inventoryComments,
    pendingDateAvailable,
    pendingNotes,
    itAppointed,
    deliveryDate,
    checklistContacted,
    checklistRemovedInventory,
    checklistDelivered,
    checklistSetupTransferred,
    deploymentComments,
    dateTaskDone,
    taskDoneBy,
  });

  const handleSaveDraft = async () => {
    setError('');
    setSaving(true);
    try {
      const { request: updated } = await api.updateRequestFields(
        request.id,
        buildCurrentFieldsPayload()
      );
      onUpdated(updated, 'Card details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const executeTransition = async (targetStage: StageId) => {
    setError('');
    setSaving(true);
    try {
      const res = await api.transitionRequest(
        request.id,
        {
          targetStage,
          fields: buildCurrentFieldsPayload(),
          sendEmail: targetStage === 'inventory_check' || targetStage === 'done',
        },
        gmailAccessToken
      );

      if (res.gmailAuthExpired) {
        onGmailExpired();
      }

      let toast = `Moved ${res.request.ticketCode} to ${STAGE_LABELS[targetStage]}.`;
      if (res.emailLog) {
        if (res.emailLog.status === 'sent') {
          toast = `Moved to ${STAGE_LABELS[targetStage]} and email sent via ${res.emailLog.deliveryMethod.toUpperCase()}.`;
        } else if (res.emailLog.status === 'logged') {
          toast = `Moved to ${STAGE_LABELS[targetStage]}. Email logged in Email Logs (connect Gmail to send live).`;
        } else {
          toast = `Moved to ${STAGE_LABELS[targetStage]}, but email failed: ${res.emailLog.errorMessage}`;
        }
      }

      setPendingEmailConfirm(null);
      onUpdated(res.request, toast);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to move card.');
      setPendingEmailConfirm(null);
    } finally {
      setSaving(false);
    }
  };

  const handleInboxMoveToInventory = () => {
    setError('');
    if (!urgencyLevel) {
      setError('Please select an Urgency level before moving to Inventory check.');
      return;
    }
    if (!itDirected.trim()) {
      setError('Please specify the IT directed to the task.');
      return;
    }
    const draft = buildInventoryCheckEmail(request, { itDirected });
    setPendingEmailConfirm({
      targetStage: 'inventory_check',
      title: 'Move to Inventory Check & Notify IT Team',
      description: 'Moving this request from Inbox triggers the IT Request notification email.',
      draft,
    });
  };

  const handleInventoryMoveToDeployment = () => {
    setError('');
    if (inventoryAvailable !== 'Yes') {
      setError('Select "Yes" for inventory availability to move to Deployment.');
      return;
    }
    executeTransition('deployment');
  };

  const handleInventoryMoveToPending = () => {
    setError('');
    if (!dateItemAvailable.trim() && !inventoryComments.trim() && !pendingNotes.trim()) {
      setError('Add availability date or comments/notes before moving to Pending.');
      return;
    }
    executeTransition('pending');
  };

  const handleDeploymentMoveToDone = () => {
    setError('');
    if (!taskDoneBy.trim()) {
      setError('Please enter Task done by (IT Name).');
      return;
    }
    if (!dateTaskDone.trim()) {
      setError('Please enter Date task done.');
      return;
    }
    const draft = buildDoneDeploymentEmail(request, {
      taskDoneBy,
      deploymentComments,
      dateTaskDone,
    });
    setPendingEmailConfirm({
      targetStage: 'done',
      title: 'Mark Done & Send Completion Email',
      description: 'Moving to Done sends the completion email to IT and the requesting employee.',
      draft,
    });
  };

  const handleDelete = async () => {
    setSaving(true);
    setError('');
    try {
      await api.deleteRequest(request.id);
      setShowDeleteConfirm(false);
      onDeleted(request.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete request.');
      setShowDeleteConfirm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConnectGmailInsideModal = async () => {
    setConnectingGmail(true);
    try {
      await onConnectGmail();
    } finally {
      setConnectingGmail(false);
    }
  };

  const todoItems = [
    {
      label: 'Get in touch with the requester',
      checked: checklistContacted,
      toggle: () => setChecklistContacted(!checklistContacted),
    },
    {
      label: 'Remove item from inventory',
      checked: checklistRemovedInventory,
      toggle: () => setChecklistRemovedInventory(!checklistRemovedInventory),
    },
    {
      label: 'Deliver the request',
      checked: checklistDelivered,
      toggle: () => setChecklistDelivered(!checklistDelivered),
    },
    {
      label: 'Setup and transfer the ITEM',
      checked: checklistSetupTransferred,
      toggle: () => setChecklistSetupTransferred(!checklistSetupTransferred),
    },
  ];

  const itemDisplay = getDisplayItemName(request);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#020812]/80 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-modal-title"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-cyan-500/30 bg-[#08192E]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-cyan-500/20 bg-[#0A1E38] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                {request.ticketCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-emerald-300">
                Stage: {STAGE_LABELS[request.stage]}
              </span>
              {request.urgencyLevel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">Urgency: {request.urgencyLevel}</span>
                </>
              )}
            </div>
            <h2
              id="card-modal-title"
              className="mt-0.5 truncate text-lg font-bold text-white"
            >
              {itemDisplay} (Qty {request.quantity}) — {request.employeeName}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close card details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body: Pipefy 2-column split */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left Column: Employee Request Info & History */}
          <div className="border-b border-cyan-500/20 bg-[#061326] p-6 lg:col-span-5 lg:border-b-0 lg:border-r">
            <h3 className="text-xs font-semibold tracking-wide text-cyan-300">
              Request Summary
            </h3>

            <dl className="mt-4 space-y-3.5 text-sm">
              <div>
                <dt className="text-xs text-slate-400">Department / Campaign</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {request.department}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Requesting Employee</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  {request.employeeName}
                </dd>
                <dd className="text-xs text-slate-300">{request.employeeEmail}</dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-slate-400">Item Request</dt>
                  <dd className="mt-0.5 font-medium text-slate-100">
                    {itemDisplay}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Quantity</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                    {request.quantity}
                  </dd>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-slate-400">Date Needed</dt>
                  <dd className="mt-0.5 font-mono text-cyan-200 tabular-nums">
                    {formatReadableDate(request.dateNeeded)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Pre-Check by IT</dt>
                  <dd className="mt-0.5 text-slate-200">
                    {request.checkedByIt || '—'}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Details of Request</dt>
                <dd className="mt-1 whitespace-pre-wrap rounded-md border border-slate-700/80 bg-[#051020] p-3 text-sm text-slate-200 leading-relaxed">
                  {request.requestDetails}
                </dd>
              </div>
            </dl>

            {/* Prior Phase Trail */}
            {(request.inboxProcessedAt ||
              request.inventoryCheckedAt ||
              request.stage === 'done') && (
              <div className="mt-6 border-t border-cyan-500/20 pt-5">
                <h4 className="text-xs font-semibold text-cyan-300">
                  Workflow History
                </h4>
                <div className="mt-3 space-y-2.5 text-xs text-slate-300">
                  {request.itDirected && (
                    <div>
                      <span className="font-medium text-white">Inbox triage:</span>{' '}
                      Urgency {request.urgencyLevel || '—'} · Directed to {request.itDirected}
                      {request.inboxNote ? ` — "${request.inboxNote}"` : ''}
                    </div>
                  )}
                  {request.inventoryAvailable && (
                    <div>
                      <span className="font-medium text-white">Inventory check:</span>{' '}
                      Available: {request.inventoryAvailable}
                      {request.itemDeliveredTo ? ` · Delivered to ${request.itemDeliveredTo}` : ''}
                      {request.inventoryComments ? ` — "${request.inventoryComments}"` : ''}
                    </div>
                  )}
                  {request.pendingDateAvailable && request.stage !== 'pending' && (
                    <div>
                      <span className="font-medium text-white">Pending restock ETA:</span>{' '}
                      {formatReadableDate(request.pendingDateAvailable)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Current Phase Action Form */}
          <div className="p-6 lg:col-span-7">
            <datalist id="it-team-datalist">
              {itTeam.map((member) => (
                <option key={member.id} value={member.fullName} />
              ))}
            </datalist>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-md border border-red-500/40 bg-red-950/60 px-3.5 py-2.5 text-sm text-red-200"
              >
                {error}
              </div>
            )}

            {/* STAGE 1: INBOX FORM */}
            {request.stage === 'inbox' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Inbox Validation Form
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Verify whether this request is valid. If invalid, delete the card. Valid
                    requests move to Inventory Check and notify the IT team via email.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-200">
                    Urgency Level <span className="text-rose-400">*</span>
                  </label>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {(['Low', 'Medium', 'High', 'Urgent'] as UrgencyLevel[]).map(
                      (lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setUrgencyLevel(lvl)}
                          className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                            urgencyLevel === lvl
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                              : 'border-slate-700 bg-[#051020] text-slate-300 hover:border-slate-500 hover:text-white'
                          }`}
                        >
                          {lvl}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="inbox-it-directed"
                    className="block text-sm font-medium text-slate-200"
                  >
                    IT Directed to the Task <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="inbox-it-directed"
                    list="it-team-datalist"
                    type="text"
                    value={itDirected}
                    onChange={(e) => setItDirected(e.target.value)}
                    placeholder="Select or type IT personnel name"
                    className={MODAL_INPUT}
                  />
                </div>

                <div>
                  <label
                    htmlFor="inbox-note"
                    className="block text-sm font-medium text-slate-200"
                  >
                    Note
                  </label>
                  <textarea
                    id="inbox-note"
                    rows={4}
                    value={inboxNote}
                    onChange={(e) => setInboxNote(e.target.value)}
                    placeholder="Add validation notes or instructions for inventory check..."
                    className={MODAL_INPUT}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cyan-500/20 pt-5">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-900/60 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Invalid Request
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      disabled={saving}
                      className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      onClick={handleInboxMoveToInventory}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                    >
                      Move to Inventory Check
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STAGE 2: INVENTORY CHECK FORM */}
            {request.stage === 'inventory_check' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Inventory Check Form
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Confirm stock availability. Move to Deployment if available, or move to Pending
                    with availability details if restocking is required.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-200">
                    Is the product available in inventory? <span className="text-rose-400">*</span>
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    {(['Yes', 'No'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setInventoryAvailable(opt)}
                        className={`rounded-md border px-4 py-2.5 text-sm font-medium transition-colors ${
                          inventoryAvailable === opt
                            ? opt === 'Yes'
                              ? 'border-emerald-400 bg-emerald-600 text-white'
                              : 'border-amber-400 bg-amber-600 text-white'
                            : 'border-slate-700 bg-[#051020] text-slate-300 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="inv-date-avail"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Date Item available
                    </label>
                    <input
                      id="inv-date-avail"
                      type="datetime-local"
                      value={dateItemAvailable}
                      onChange={(e) => setDateItemAvailable(e.target.value)}
                      className={`${MODAL_INPUT} font-mono tabular-nums`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="inv-delivered-to"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Item delivered to (IT Name)
                    </label>
                    <input
                      id="inv-delivered-to"
                      list="it-team-datalist"
                      type="text"
                      value={itemDeliveredTo}
                      onChange={(e) => setItemDeliveredTo(e.target.value)}
                      placeholder="IT Name"
                      className={MODAL_INPUT}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="inv-comments"
                    className="block text-sm font-medium text-slate-200"
                  >
                    Comments and Notes
                  </label>
                  <textarea
                    id="inv-comments"
                    rows={4}
                    value={inventoryComments}
                    onChange={(e) => setInventoryComments(e.target.value)}
                    placeholder="Type here ..."
                    className={MODAL_INPUT}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cyan-500/20 pt-5">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    Save Progress
                  </button>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleInventoryMoveToPending}
                      disabled={saving}
                      className="rounded-md border border-amber-400/40 bg-amber-950/50 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-900/60 whitespace-nowrap"
                    >
                      Move to Pending
                    </button>
                    <button
                      type="button"
                      onClick={handleInventoryMoveToDeployment}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                    >
                      Move to Deployment
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STAGE 3: PENDING FORM */}
            {request.stage === 'pending' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Pending Availability Form
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Track expected availability for out-of-stock items. Once ready, move back to
                    Inventory Check.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="pending-date"
                    className="block text-sm font-medium text-slate-200"
                  >
                    Date Item available
                  </label>
                  <input
                    id="pending-date"
                    type="date"
                    value={pendingDateAvailable}
                    onChange={(e) => setPendingDateAvailable(e.target.value)}
                    className={`${MODAL_INPUT} font-mono tabular-nums`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pending-notes"
                    className="block text-sm font-medium text-slate-200"
                  >
                    Availability Details & Notes
                  </label>
                  <textarea
                    id="pending-notes"
                    rows={4}
                    value={pendingNotes}
                    onChange={(e) => setPendingNotes(e.target.value)}
                    placeholder="Supplier ETA, purchase order reference, or restock notes..."
                    className={MODAL_INPUT}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cyan-500/20 pt-5">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    Save Progress
                  </button>
                  <button
                    type="button"
                    onClick={() => executeTransition('inventory_check')}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                  >
                    Move to Inventory Check
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* STAGE 4: DEPLOYMENT FORM */}
            {request.stage === 'deployment' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Deployment Form
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Complete the deployment checklist, assign the technician, and move to Done to
                    automatically notify IT and the requesting employee.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="dep-appointed"
                      className="block text-sm font-medium text-slate-200"
                    >
                      IT appointed to Setup the items
                    </label>
                    <input
                      id="dep-appointed"
                      list="it-team-datalist"
                      type="text"
                      value={itAppointed}
                      onChange={(e) => setItAppointed(e.target.value)}
                      placeholder="IT Name"
                      className={MODAL_INPUT}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dep-delivery-date"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Delivery / Installation date
                    </label>
                    <input
                      id="dep-delivery-date"
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      className={`${MODAL_INPUT} font-mono tabular-nums`}
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-sm font-medium text-slate-200">
                    To do list
                  </span>
                  <div className="mt-2 space-y-2">
                    {todoItems.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.toggle}
                        className={`flex w-full items-center gap-3 rounded-md border px-3.5 py-2.5 text-left text-sm transition-colors ${
                          item.checked
                            ? 'border-emerald-400/40 bg-emerald-950/50 text-emerald-200'
                            : 'border-slate-700 bg-[#051020] text-slate-200 hover:border-slate-500'
                        }`}
                      >
                        {item.checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <span className={item.checked ? 'line-through opacity-80' : ''}>
                          {item.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="dep-comments"
                    className="block text-sm font-medium text-slate-200"
                  >
                    Comments and Notes
                  </label>
                  <textarea
                    id="dep-comments"
                    rows={3}
                    value={deploymentComments}
                    onChange={(e) => setDeploymentComments(e.target.value)}
                    placeholder="Type here ..."
                    className={MODAL_INPUT}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="dep-date-done"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Date task done <span className="text-rose-400">*</span>
                    </label>
                    <input
                      id="dep-date-done"
                      type="datetime-local"
                      value={dateTaskDone}
                      onChange={(e) => setDateTaskDone(e.target.value)}
                      className={`${MODAL_INPUT} font-mono tabular-nums`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dep-done-by"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Task done by <span className="text-rose-400">*</span>
                    </label>
                    <input
                      id="dep-done-by"
                      list="it-team-datalist"
                      type="text"
                      value={taskDoneBy}
                      onChange={(e) => setTaskDoneBy(e.target.value)}
                      placeholder="IT Name"
                      className={MODAL_INPUT}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cyan-500/20 pt-5">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    Save Progress
                  </button>
                  <button
                    type="button"
                    onClick={handleDeploymentMoveToDone}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                  >
                    Move to Done
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* STAGE 5: DONE SUMMARY */}
            {request.stage === 'done' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Deployment Completed
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    This request has been deployed and archived. Completion details are listed below.
                  </p>
                </div>

                <dl className="grid grid-cols-1 gap-4 rounded-md border border-slate-700/80 bg-[#051020] p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-slate-400">IT Appointed</dt>
                    <dd className="mt-0.5 font-medium text-slate-100">
                      {request.itAppointed || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">Task Done By</dt>
                    <dd className="mt-0.5 font-medium text-slate-100">
                      {request.taskDoneBy || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">Delivery / Install Date</dt>
                    <dd className="mt-0.5 font-mono text-cyan-200 tabular-nums">
                      {formatReadableDate(request.deliveryDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">Date Task Done</dt>
                    <dd className="mt-0.5 font-mono text-cyan-200 tabular-nums">
                      {formatReadableDateTime(request.dateTaskDone)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-400">Comments and Notes</dt>
                    <dd className="mt-1 whitespace-pre-wrap text-slate-200">
                      {request.deploymentComments || 'None'}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center justify-between border-t border-cyan-500/20 pt-5">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-900/60 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Record
                  </button>

                  <button
                    type="button"
                    onClick={() => executeTransition('deployment')}
                    disabled={saving}
                    className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    Reopen to Deployment
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showDeleteConfirm && (
        <ConfirmActionModal
          mode="delete"
          ticketCode={request.ticketCode}
          employeeName={request.employeeName}
          itemLabel={itemDisplay}
          loading={saving}
          onConfirm={handleDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {pendingEmailConfirm && (
        <ConfirmActionModal
          mode="email"
          title={pendingEmailConfirm.title}
          description={pendingEmailConfirm.description}
          emailDraft={pendingEmailConfirm.draft}
          gmailConnected={Boolean(gmailAccessToken)}
          gmailEmail={gmailEmail}
          smtpConfigured={smtpConfigured}
          onConnectGmail={handleConnectGmailInsideModal}
          connectingGmail={connectingGmail}
          loading={saving}
          onConfirm={() => executeTransition(pendingEmailConfirm.targetStage)}
          onCancel={() => setPendingEmailConfirm(null)}
        />
      )}
    </div>
  );
};
