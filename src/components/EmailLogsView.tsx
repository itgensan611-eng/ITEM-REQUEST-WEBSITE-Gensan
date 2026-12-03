import React, { useEffect, useState } from 'react';
import { Eye, Mail, RefreshCw, Send, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatReadableDateTime } from '../lib/emailTemplates';
import type { EmailLog } from '../types';
import { GoogleSignInButton } from './ConfirmActionModal';

interface EmailLogsViewProps {
  gmailAccessToken: string | null;
  gmailEmail: string | null;
  smtpConfigured: boolean;
  onConnectGmail: () => Promise<void>;
  onGmailExpired: () => void;
}

export const EmailLogsView: React.FC<EmailLogsViewProps> = ({
  gmailAccessToken,
  gmailEmail,
  smtpConfigured,
  onConnectGmail,
  onGmailExpired,
}) => {
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [previewLog, setPreviewLog] = useState<EmailLog | null>(null);
  const [confirmResendLog, setConfirmResendLog] = useState<EmailLog | null>(null);
  const [sending, setSending] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const loadLogs = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getEmailLogs();
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load email logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleConfirmResend = async () => {
    if (!confirmResendLog) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const res = await api.resendEmailLog(confirmResendLog.id, gmailAccessToken);
      if (res.gmailAuthExpired) {
        onGmailExpired();
      }
      if (res.log.status === 'sent') {
        setNotice(`Email sent to ${res.log.recipients}.`);
      } else {
        setError(res.log.errorMessage || 'Email dispatch failed.');
      }
      setConfirmResendLog(null);
      await loadLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend email.');
      setConfirmResendLog(null);
    } finally {
      setSending(false);
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await onConnectGmail();
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-5 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Automated Email Logs</h1>
          <p className="mt-1 text-sm text-slate-300">
            Audit trail of IT Request notifications (Inbox → Inventory check) and DONE Deployment
            emails (Deployment → Done).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {gmailAccessToken ? (
            <span className="text-xs font-medium text-emerald-300">
              Gmail Active ({gmailEmail || 'Connected'})
            </span>
          ) : (
            <GoogleSignInButton
              onClick={handleConnect}
              disabled={connecting}
              label={connecting ? 'Connecting...' : 'Connect Gmail Sender'}
            />
          )}

          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A1E38] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="mb-4 rounded-md border border-emerald-400/40 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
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
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Ticket</th>
                <th className="px-4 py-3">Trigger</th>
                <th className="px-4 py-3">Subject & Recipients</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                    Loading email history...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                    No automated emails triggered yet. Moving a card from Inbox to Inventory Check
                    or Deployment to Done creates an email record here.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#0D2340]/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                      {formatReadableDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-cyan-300 tabular-nums whitespace-nowrap">
                      {log.ticketCode || `#${log.requestId}`}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-200 whitespace-nowrap">
                      {log.triggerStage === 'inventory_check'
                        ? 'Inbox → Inventory'
                        : 'Deployment → Done'}
                    </td>
                    <td className="px-4 py-3 max-w-md">
                      <p className="font-medium text-white truncate">{log.subject}</p>
                      <p className="text-xs text-slate-400 truncate">{log.recipients}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          log.status === 'sent'
                            ? 'text-emerald-300'
                            : log.status === 'failed'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {log.status === 'sent'
                          ? `Sent (${log.deliveryMethod.toUpperCase()})`
                          : log.status === 'failed'
                            ? 'Failed'
                            : 'Queued / Logged'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewLog(log)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#051020] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-white"
                        >
                          <Eye className="h-3 w-3" />
                          View
                        </button>
                        {log.status !== 'sent' &&
                          (Boolean(gmailAccessToken) || smtpConfigured) && (
                            <button
                              type="button"
                              onClick={() => setConfirmResendLog(log)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                            >
                              <Send className="h-3 w-3" />
                              Send
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Email Body Preview Modal */}
      {previewLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-2xl rounded-xl border border-cyan-500/30 bg-[#08192E] p-6"
          >
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-cyan-300" />
                <h2 className="text-base font-semibold text-white">
                  Email Record — {previewLog.ticketCode}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewLog(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div>
                <span className="font-medium text-slate-400">To: </span>
                <span className="font-mono text-cyan-200">{previewLog.recipients}</span>
              </div>
              <div>
                <span className="font-medium text-slate-400">Subject: </span>
                <span className="font-medium text-white">{previewLog.subject}</span>
              </div>
              {previewLog.errorMessage && (
                <div className="rounded border border-amber-400/40 bg-amber-950/50 p-2 text-amber-200">
                  {previewLog.errorMessage}
                </div>
              )}
              <pre className="mt-3 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-700/80 bg-[#051020] p-4 font-sans text-xs text-slate-200 leading-relaxed">
                {previewLog.body}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Resend Confirmation Modal */}
      {confirmResendLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-xl border border-cyan-500/30 bg-[#08192E] p-6"
          >
            <h3 className="text-base font-semibold text-white">
              Send Queued Email Now?
            </h3>
            <p className="mt-1 text-xs text-slate-300">
              This will send the notification email via{' '}
              {gmailAccessToken ? `Gmail (${gmailEmail})` : 'SMTP'} to:
            </p>
            <p className="mt-2 rounded border border-slate-700/80 bg-[#051020] p-2 font-mono text-xs text-cyan-200 break-all">
              {confirmResendLog.recipients}
            </p>
            <p className="mt-2 text-xs font-medium text-white">
              Subject: {confirmResendLog.subject}
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmResendLog(null)}
                disabled={sending}
                className="rounded-md border border-slate-700 bg-[#051020] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResend}
                disabled={sending}
                className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {sending ? 'Sending...' : 'Confirm & Send Email'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
