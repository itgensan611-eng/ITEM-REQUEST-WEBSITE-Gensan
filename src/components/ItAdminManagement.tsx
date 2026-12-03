import React, { useEffect, useRef, useState } from 'react';
import { Database, Download, Pencil, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatReadableDate, getDisplayItemName } from '../lib/emailTemplates';
import type { AdminRole, EmailLog, ItAdmin, ItemRequest } from '../types';

interface ItAdminManagementProps {
  currentAdmin: ItAdmin;
  onTeamChanged: () => void;
}

type DbTableTab = 'item_requests' | 'it_admins' | 'email_logs';

const MODAL_INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ItAdminManagement: React.FC<ItAdminManagementProps> = ({
  currentAdmin,
  onTeamChanged,
}) => {
  const [admins, setAdmins] = useState<ItAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Database explorer state
  const [dbOpen, setDbOpen] = useState(false);
  const [dbLoading, setDbLoading] = useState(false);
  const [dbFile, setDbFile] = useState('data/it_requests.db');
  const [dbTab, setDbTab] = useState<DbTableTab>('item_requests');
  const [dbRequests, setDbRequests] = useState<ItemRequest[]>([]);
  const [dbAdmins, setDbAdmins] = useState<ItAdmin[]>([]);
  const [dbLogs, setDbLogs] = useState<EmailLog[]>([]);

  // Add / Edit modal
  const [showForm, setShowForm] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<ItAdmin | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AdminRole>('IT Admin');
  const [password, setPassword] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<ItAdmin | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const canManage = currentAdmin.role !== 'IT Support';

  const loadAdmins = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getAdmins();
      setAdmins(data.admins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load IT accounts.');
    } finally {
      setLoading(false);
    }
  };

  const loadDatabaseOverview = async () => {
    setDbLoading(true);
    try {
      const overview = await api.getDatabaseOverview();
      setDbFile(overview.dbFile);
      setDbRequests(overview.requests);
      setDbAdmins(overview.admins);
      setDbLogs(overview.emailLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load database tables.');
    } finally {
      setDbLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  useEffect(() => {
    if (dbOpen) {
      loadDatabaseOverview();
    }
  }, [dbOpen]);

  const openCreateModal = () => {
    setEditingAdmin(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setRole('IT Admin');
    setPassword('');
    setIsActive(true);
    setError('');
    setShowForm(true);
  };

  const openEditModal = (admin: ItAdmin) => {
    setEditingAdmin(admin);
    setFullName(admin.fullName);
    setUsername(admin.username);
    setEmail(admin.email);
    setRole(admin.role);
    setPassword('');
    setIsActive(admin.isActive);
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const trimmedName = fullName.trim();
    const trimmedUsername = username.trim().toLowerCase();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setError('Please enter a Full Name (at least 2 characters).');
      return;
    }
    if (!editingAdmin && !/^[a-z0-9._@-]{3,80}$/.test(trimmedUsername)) {
      setError('Username must be 3–80 characters (letters, numbers, ., _, -, @).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid Email address.');
      return;
    }
    if (!editingAdmin && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (editingAdmin && password.length > 0 && password.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }

    setSaving(true);
    try {
      if (editingAdmin) {
        await api.updateAdmin(editingAdmin.id, {
          fullName: trimmedName,
          email: trimmedEmail,
          role,
          isActive,
          ...(password ? { password } : {}),
        });
        setNotice(`Updated IT account for ${trimmedName}.`);
      } else {
        await api.createAdmin({
          fullName: trimmedName,
          username: trimmedUsername,
          email: trimmedEmail,
          role,
          password,
        });
        setNotice(`Created IT login for ${trimmedName}.`);
      }
      setShowForm(false);
      await loadAdmins();
      if (dbOpen) await loadDatabaseOverview();
      onTeamChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save IT account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setError('');
    try {
      await api.deleteAdmin(deleteTarget.id);
      setNotice(`Removed IT account ${deleteTarget.username}.`);
      setDeleteTarget(null);
      await loadAdmins();
      if (dbOpen) await loadDatabaseOverview();
      onTeamChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete IT account.');
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleExportRequestsCsv = () => {
    const headers = [
      'Ticket Code',
      'Stage',
      'Department',
      'Employee Name',
      'Employee Email',
      'Item Request',
      'Quantity',
      'Details',
      'Date Needed',
      'Urgency',
      'IT Directed',
      'Inventory Available',
      'Task Done By',
      'Date Task Done',
      'Created At',
    ];
    const rows = dbRequests.map((r) => [
      r.ticketCode,
      r.stage,
      r.department,
      r.employeeName,
      r.employeeEmail,
      getDisplayItemName(r),
      r.quantity,
      r.requestDetails,
      r.dateNeeded,
      r.urgencyLevel,
      r.itDirected,
      r.inventoryAvailable,
      r.taskDoneBy,
      r.dateTaskDone,
      r.createdAt,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map(escapeCsvCell).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `it-item-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJsonBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      requests: dbRequests,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gensan-it-requests-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRestoringBackup(true);
    setError('');
    setNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as
        | { requests?: Array<Record<string, unknown>> }
        | Array<Record<string, unknown>>;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.requests)
          ? parsed.requests
          : [];
      if (list.length === 0) {
        setError('Backup file does not contain any valid item requests.');
        return;
      }
      const res = await api.restoreRequestsFromCloud(list);
      setNotice(`Restored ${res.restored} request(s) into the database.`);
      await loadDatabaseOverview();
      onTeamChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to restore backup JSON file.'
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-8">
      <div>
        <div className="mb-6 flex flex-col gap-4 rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-5 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-white">
              IT Login Management
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              Manage IT administrator accounts authorized to review, process, and deploy item requests.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDbOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#0A1E38] px-3.5 py-2 text-sm font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white whitespace-nowrap shrink-0"
            >
              <Database className="h-4 w-4 text-cyan-300" />
              {dbOpen ? 'Hide Database' : 'Open Database'}
            </button>

            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add IT Login
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="mb-4 rounded-md border border-emerald-400/40 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        {error && !showForm && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-500/40 bg-red-950/60 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-cyan-500/20 bg-[#08192E]/90 backdrop-blur-md">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
              <thead className="bg-[#061325] text-xs font-semibold text-cyan-200">
                <tr>
                  <th className="px-4 py-3">Full Name</th>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-400">
                      Loading IT accounts...
                    </td>
                  </tr>
                ) : admins.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-400">
                      No IT accounts found.
                    </td>
                  </tr>
                ) : (
                  admins.map((adm) => {
                    const isSelf = adm.id === currentAdmin.id;
                    const canEditRow =
                      canManage &&
                      (adm.role !== 'Super Admin' || currentAdmin.role === 'Super Admin');

                    return (
                      <tr key={adm.id} className="hover:bg-[#0D2340]/70">
                        <td className="px-4 py-3 font-medium text-white">
                          {adm.fullName}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-cyan-300">
                              (You)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-cyan-200">
                          {adm.username}
                        </td>
                        <td className="px-4 py-3 text-slate-300">{adm.email}</td>
                        <td className="px-4 py-3 text-slate-200">{adm.role}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-xs font-medium ${
                              adm.isActive ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {adm.isActive ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-400 tabular-nums">
                          {formatReadableDate(adm.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canEditRow ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditModal(adm)}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#051020] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-white"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                              {currentAdmin.role === 'Super Admin' && !isSelf && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(adm)}
                                  className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/50 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-900/60"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">Read only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Built-in Database Explorer & Export */}
      {dbOpen && (
        <section className="rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-5 backdrop-blur-md">
          <div className="flex flex-col gap-3 border-b border-cyan-500/20 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-white">
                SQLite Database Browser
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Source file: <span className="font-mono text-cyan-200">{dbFile}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-slate-700/70 bg-[#051020] p-1">
                <button
                  type="button"
                  onClick={() => setDbTab('item_requests')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    dbTab === 'item_requests'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'border border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  item_requests ({dbRequests.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDbTab('it_admins')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    dbTab === 'it_admins'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'border border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  it_admins ({dbAdmins.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDbTab('email_logs')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    dbTab === 'email_logs'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'border border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  email_logs ({dbLogs.length})
                </button>
              </div>

              <button
                type="button"
                onClick={loadDatabaseOverview}
                disabled={dbLoading}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${dbLoading ? 'animate-spin' : ''}`} />
                Reload
              </button>

              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportJsonBackup}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                disabled={restoringBackup}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {restoringBackup ? 'Restoring...' : 'Restore JSON'}
              </button>

              {dbTab === 'item_requests' && dbRequests.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportJsonBackup}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Backup JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRequestsCsv}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            {dbLoading ? (
              <p className="py-6 text-center text-sm text-slate-400">Loading table rows...</p>
            ) : dbTab === 'item_requests' ? (
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-[#061325] font-semibold text-cyan-200">
                  <tr>
                    <th className="px-3 py-2.5">Ticket</th>
                    <th className="px-3 py-2.5">Stage</th>
                    <th className="px-3 py-2.5">Employee</th>
                    <th className="px-3 py-2.5">Department</th>
                    <th className="px-3 py-2.5">Item</th>
                    <th className="px-3 py-2.5">Qty</th>
                    <th className="px-3 py-2.5">Date Needed</th>
                    <th className="px-3 py-2.5">IT Assigned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {dbRequests.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-slate-400">
                        No rows in item_requests yet.
                      </td>
                    </tr>
                  ) : (
                    dbRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-[#0D2340]/60">
                        <td className="px-3 py-2 font-mono text-cyan-300 tabular-nums">
                          {r.ticketCode}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300">{r.stage}</td>
                        <td className="px-3 py-2 text-white">{r.employeeName}</td>
                        <td className="px-3 py-2 text-slate-300">{r.department}</td>
                        <td className="px-3 py-2 text-slate-100">{getDisplayItemName(r)}</td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-200">
                          {r.quantity}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-300">
                          {formatReadableDate(r.dateNeeded)}
                        </td>
                        <td className="px-3 py-2 text-slate-300">
                          {r.taskDoneBy || r.itAppointed || r.itDirected || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : dbTab === 'it_admins' ? (
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-[#061325] font-semibold text-cyan-200">
                  <tr>
                    <th className="px-3 py-2.5">ID</th>
                    <th className="px-3 py-2.5">Username</th>
                    <th className="px-3 py-2.5">Full Name</th>
                    <th className="px-3 py-2.5">Email</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5">Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {dbAdmins.map((a) => (
                    <tr key={a.id} className="hover:bg-[#0D2340]/60">
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-300">{a.id}</td>
                      <td className="px-3 py-2 font-mono text-cyan-300">{a.username}</td>
                      <td className="px-3 py-2 text-white">{a.fullName}</td>
                      <td className="px-3 py-2 text-slate-300">{a.email}</td>
                      <td className="px-3 py-2 text-slate-200">{a.role}</td>
                      <td className="px-3 py-2 text-slate-200">{a.isActive ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-[#061325] font-semibold text-cyan-200">
                  <tr>
                    <th className="px-3 py-2.5">ID</th>
                    <th className="px-3 py-2.5">Ticket</th>
                    <th className="px-3 py-2.5">Stage</th>
                    <th className="px-3 py-2.5">Subject</th>
                    <th className="px-3 py-2.5">Method</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {dbLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                        No rows in email_logs yet.
                      </td>
                    </tr>
                  ) : (
                    dbLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-[#0D2340]/60">
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-300">{l.id}</td>
                        <td className="px-3 py-2 font-mono text-cyan-300">
                          {l.ticketCode || `#${l.requestId}`}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300">{l.triggerStage}</td>
                        <td className="px-3 py-2 text-white">{l.subject}</td>
                        <td className="px-3 py-2 font-mono text-slate-300">{l.deliveryMethod}</td>
                        <td className="px-3 py-2 font-mono text-slate-200">{l.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* Add / Edit IT Admin Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-xl border border-cyan-500/30 bg-[#08192E] p-6"
          >
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
              <h2 className="text-base font-semibold text-white">
                {editingAdmin ? `Edit ${editingAdmin.username}` : 'Add IT Login Account'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate autoComplete="off" className="mt-4 space-y-4">
              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
                >
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="mgmt-fullname"
                  className="block text-xs font-medium text-slate-200"
                >
                  Full Name
                </label>
                <input
                  id="mgmt-fullname"
                  name="admin_full_name"
                  type="text"
                  autoComplete="one-time-code"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Juan Dela Cruz"
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              {!editingAdmin && (
                <div>
                  <label
                    htmlFor="mgmt-username"
                    className="block text-xs font-medium text-slate-200"
                  >
                    Username
                  </label>
                  <input
                    id="mgmt-username"
                    name="admin_new_username"
                    type="text"
                    readOnly
                    onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                    autoComplete="one-time-code"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="e.g. jdelacruz"
                    className={MODAL_INPUT_CLASS}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    3–80 characters (no spaces), e.g. jdelacruz
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="mgmt-email"
                  className="block text-xs font-medium text-slate-200"
                >
                  Email
                </label>
                <input
                  id="mgmt-email"
                  name="admin_new_email"
                  type="email"
                  readOnly
                  onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                  autoComplete="one-time-code"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. jdelacruz@sixelevencenter.com"
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="mgmt-role"
                  className="block text-xs font-medium text-slate-200"
                >
                  Role
                </label>
                <select
                  id="mgmt-role"
                  name="admin_role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as AdminRole)}
                  className={MODAL_INPUT_CLASS}
                >
                  {currentAdmin.role === 'Super Admin' && (
                    <option value="Super Admin" className="bg-[#051020] text-slate-100">
                      Super Admin
                    </option>
                  )}
                  <option value="IT Admin" className="bg-[#051020] text-slate-100">
                    IT Admin
                  </option>
                  <option value="IT Support" className="bg-[#051020] text-slate-100">
                    IT Support
                  </option>
                </select>
              </div>

              {editingAdmin && (
                <div className="flex items-center justify-between rounded-md border border-slate-700/80 bg-[#051020] px-3 py-2.5">
                  <span className="text-xs font-medium text-slate-200">
                    Account Status
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsActive(!isActive)}
                    className={`rounded px-2.5 py-1 text-xs font-medium ${
                      isActive
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-700 text-slate-200'
                    }`}
                  >
                    {isActive ? 'Active' : 'Suspended'}
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="mgmt-password"
                  className="block text-xs font-medium text-slate-200"
                >
                  {editingAdmin
                    ? 'New Password (leave blank to keep current)'
                    : 'Password (min. 6 characters)'}
                </label>
                <input
                  id="mgmt-password"
                  name="admin_new_password"
                  type="password"
                  readOnly
                  onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter at least 6 characters"
                  className={MODAL_INPUT_CLASS}
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-cyan-500/20 pt-4">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-md border border-slate-700 bg-[#051020] px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingAdmin ? 'Save Changes' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-xl border border-red-500/35 bg-[#08192E] p-6"
          >
            <h3 className="text-base font-semibold text-white">
              Delete IT Login?
            </h3>
            <p className="mt-2 text-sm text-slate-300">
              Remove <span className="font-medium text-white">{deleteTarget.fullName}</span> (
              <span className="font-mono text-cyan-300">{deleteTarget.username}</span>) from IT management access?
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="rounded-md bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-500"
              >
                {saving ? 'Deleting...' : 'Delete Account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
