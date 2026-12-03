import React, { useMemo, useState } from 'react';
import { Link2, Plus, RefreshCw, Search } from 'lucide-react';
import { formatReadableDate, getDisplayItemName } from '../lib/emailTemplates';
import {
  STAGES,
  type ItemRequest,
  type ItTeamMember,
  type StageId,
  type UrgencyLevel,
} from '../types';
import { CardWorkflowModal } from './CardWorkflowModal';
import { GoogleSignInButton } from './ConfirmActionModal';

interface KanbanBoardProps {
  requests: ItemRequest[];
  itTeam: ItTeamMember[];
  currentAdminName: string;
  loading: boolean;
  gmailAccessToken: string | null;
  gmailEmail: string | null;
  smtpConfigured: boolean;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => Promise<void>;
  onGmailExpired: () => void;
  onRefresh: () => Promise<void>;
  onOpenPublicForm: () => void;
  onCopyFormLink: () => void;
  onRequestUpdated: (updated: ItemRequest, toastMessage?: string) => void;
  onRequestDeleted: (deletedId: number) => void;
}

const URGENCY_TEXT_CLASS: Record<UrgencyLevel, string> = {
  Urgent: 'text-rose-300 font-semibold',
  High: 'text-amber-300 font-semibold',
  Medium: 'text-cyan-300 font-medium',
  Low: 'text-slate-400',
};

const STAGE_TOP_BAR: Record<StageId, string> = {
  inbox: 'border-t-slate-400',
  inventory_check: 'border-t-cyan-400',
  pending: 'border-t-amber-400',
  deployment: 'border-t-sky-400',
  done: 'border-t-emerald-400',
};

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  requests,
  itTeam,
  currentAdminName,
  loading,
  gmailAccessToken,
  gmailEmail,
  smtpConfigured,
  onConnectGmail,
  onDisconnectGmail,
  onGmailExpired,
  onRefresh,
  onOpenPublicForm,
  onCopyFormLink,
  onRequestUpdated,
  onRequestDeleted,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | UrgencyLevel>('ALL');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [dragOverStage, setDragOverStage] = useState<StageId | null>(null);
  const [connectingGmail, setConnectingGmail] = useState(false);

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedId) || null,
    [requests, selectedId]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (urgencyFilter !== 'ALL' && req.urgencyLevel !== urgencyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        req.ticketCode.toLowerCase().includes(q) ||
        req.employeeName.toLowerCase().includes(q) ||
        req.department.toLowerCase().includes(q) ||
        req.itemRequest.toLowerCase().includes(q) ||
        req.itemRequestOther.toLowerCase().includes(q) ||
        req.requestDetails.toLowerCase().includes(q)
      );
    });
  }, [requests, searchQuery, urgencyFilter]);

  const requestsByStage = useMemo(() => {
    const grouped: Record<StageId, ItemRequest[]> = {
      inbox: [],
      inventory_check: [],
      pending: [],
      deployment: [],
      done: [],
    };
    for (const req of filteredRequests) {
      grouped[req.stage]?.push(req);
    }
    return grouped;
  }, [filteredRequests]);

  const handleDropOnColumn = (targetStage: StageId) => {
    setDragOverStage(null);
    if (draggedId === null) return;
    const card = requests.find((r) => r.id === draggedId);
    setDraggedId(null);
    if (!card || card.stage === targetStage) return;
    // Open the Pipefy phase modal so required stage inputs & email confirmation are completed cleanly
    setSelectedId(card.id);
  };

  const handleConnectGmailClick = async () => {
    setConnectingGmail(true);
    try {
      await onConnectGmail();
    } finally {
      setConnectingGmail(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6">
      {/* Workspace Toolbar */}
      <div className="mb-5 flex flex-col gap-4 rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-4 backdrop-blur-md lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket, employee, station, item..."
              className="w-full rounded-md border border-slate-700/90 bg-[#051020] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-700/70 bg-[#051020] p-1">
            {(['ALL', 'Urgent', 'High', 'Medium', 'Low'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setUrgencyFilter(lvl)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  urgencyFilter === lvl
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'border border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {lvl === 'ALL' ? 'All Urgencies' : lvl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {gmailAccessToken ? (
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>
                Gmail connected:{' '}
                <span className="font-medium text-emerald-300">
                  {gmailEmail || 'Active'}
                </span>
              </span>
              <button
                type="button"
                onClick={onDisconnectGmail}
                className="text-slate-400 underline hover:text-white whitespace-nowrap"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              onClick={handleConnectGmailClick}
              disabled={connectingGmail}
              label={connectingGmail ? 'Connecting Gmail...' : 'Connect Gmail Sender'}
            />
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={onCopyFormLink}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white whitespace-nowrap shrink-0"
          >
            <Link2 className="h-3.5 w-3.5" />
            Copy Form Link
          </button>

          <button
            type="button"
            onClick={onOpenPublicForm}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Request
          </button>
        </div>
      </div>

      {/* Pipefy 5-Stage Kanban Board */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        {STAGES.map((stage) => {
          const cards = requestsByStage[stage.id];
          const isDropTarget = dragOverStage === stage.id;

          return (
            <section
              key={stage.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverStage(stage.id);
              }}
              onDragLeave={() => setDragOverStage(null)}
              onDrop={() => handleDropOnColumn(stage.id)}
              className={`flex min-h-[540px] flex-col rounded-xl border border-t-2 bg-[#071528]/85 backdrop-blur-md transition-colors ${STAGE_TOP_BAR[stage.id]} ${
                isDropTarget
                  ? 'border-cyan-400 bg-cyan-950/30'
                  : 'border-cyan-500/20'
              }`}
            >
              {/* Column Header */}
              <div className="flex items-center justify-between border-b border-cyan-500/15 bg-[#0A1D36]/90 px-3.5 py-3 rounded-t-lg">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-white truncate">
                    {stage.label}
                  </h2>
                  <p className="text-xs text-slate-400 truncate">{stage.description}</p>
                </div>
                <span className="ml-2 font-mono text-xs font-semibold text-cyan-200 tabular-nums shrink-0">
                  {cards.length}
                </span>
              </div>

              {/* Column Cards */}
              <div className="flex flex-1 flex-col gap-2.5 p-2.5">
                {loading && requests.length === 0 ? (
                  <div className="space-y-2.5">
                    <div className="h-24 rounded-lg border border-slate-700/60 bg-[#0B203B]/70" />
                    <div className="h-24 rounded-lg border border-slate-700/60 bg-[#0B203B]/70" />
                  </div>
                ) : cards.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-slate-700/80 px-4 py-8 text-center">
                    <p className="text-xs font-medium text-slate-400">
                      No cards in {stage.label}
                    </p>
                    {stage.id === 'inbox' && (
                      <button
                        type="button"
                        onClick={onOpenPublicForm}
                        className="mt-2 text-xs font-medium text-emerald-300 hover:text-emerald-200 hover:underline"
                      >
                        Submit first request
                      </button>
                    )}
                  </div>
                ) : (
                  cards.map((card) => {
                    const itemDisplay = getDisplayItemName(card);
                    const doneChecks = [
                      card.checklistContacted,
                      card.checklistRemovedInventory,
                      card.checklistDelivered,
                      card.checklistSetupTransferred,
                    ].filter(Boolean).length;

                    return (
                      <button
                        key={card.id}
                        type="button"
                        draggable
                        onDragStart={() => setDraggedId(card.id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverStage(null);
                        }}
                        onClick={() => setSelectedId(card.id)}
                        className="group w-full rounded-lg border border-slate-700/80 bg-[#0B1F3A]/95 p-3.5 text-left transition-colors hover:border-cyan-400/70 hover:bg-[#0E2646] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                          <span className="font-mono font-medium text-cyan-300 tabular-nums">
                            {card.ticketCode}
                          </span>
                          <span className="tabular-nums text-slate-300">Qty {card.quantity}</span>
                        </div>

                        <h3 className="mt-1.5 text-sm font-semibold text-white group-hover:text-emerald-300 line-clamp-1">
                          {itemDisplay}
                        </h3>

                        <p className="mt-1 text-xs text-slate-300 line-clamp-2 leading-relaxed">
                          {card.requestDetails}
                        </p>

                        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-400 truncate">
                          <span className="font-medium text-slate-200 truncate">
                            {card.employeeName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{card.department}</span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-700/70 pt-2 text-[11px] text-slate-400">
                          <span className="font-mono tabular-nums">
                            Need {formatReadableDate(card.dateNeeded)}
                          </span>

                          {card.urgencyLevel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  URGENCY_TEXT_CLASS[card.urgencyLevel as UrgencyLevel]
                                }
                              >
                                {card.urgencyLevel}
                              </span>
                            </>
                          )}

                          {card.stage === 'deployment' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-cyan-300">
                                {doneChecks}/4 tasks
                              </span>
                            </>
                          )}

                          {(card.itAppointed || card.itDirected || card.taskDoneBy) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate text-slate-300">
                                IT: {card.taskDoneBy || card.itAppointed || card.itDirected}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>

      {selectedRequest && (
        <CardWorkflowModal
          request={selectedRequest}
          itTeam={itTeam}
          currentAdminName={currentAdminName}
          gmailAccessToken={gmailAccessToken}
          gmailEmail={gmailEmail}
          smtpConfigured={smtpConfigured}
          onConnectGmail={onConnectGmail}
          onGmailExpired={onGmailExpired}
          onClose={() => setSelectedId(null)}
          onUpdated={(updated, toast) => {
            onRequestUpdated(updated, toast);
            setSelectedId(null);
          }}
          onDeleted={(deletedId) => {
            onRequestDeleted(deletedId);
            setSelectedId(null);
          }}
        />
      )}
    </div>
  );
};
