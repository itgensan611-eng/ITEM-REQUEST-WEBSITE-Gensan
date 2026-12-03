import React from 'react';
import { Mail, Trash2, X } from 'lucide-react';
import type { EmailDraft } from '../lib/emailTemplates';

interface DeleteConfirmProps {
  mode: 'delete';
  ticketCode: string;
  employeeName: string;
  itemLabel: string;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

interface EmailConfirmProps {
  mode: 'email';
  title: string;
  description: string;
  emailDraft: EmailDraft;
  gmailConnected: boolean;
  gmailEmail: string | null;
  smtpConfigured: boolean;
  onConnectGmail: () => void;
  connectingGmail: boolean;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

type ConfirmActionModalProps = DeleteConfirmProps | EmailConfirmProps;

export const GoogleSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}> = ({ onClick, disabled, label = 'Sign in with Google' }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="gsi-material-button"
  >
    <div className="gsi-material-button-content-wrapper">
      <div className="gsi-material-button-icon">
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          style={{ display: 'block' }}
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
          <path fill="none" d="M0 0h48v48H0z" />
        </svg>
      </div>
      <span className="gsi-material-button-contents">{label}</span>
    </div>
  </button>
);

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = (props) => {
  if (props.mode === 'delete') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
          className="w-full max-w-md rounded-xl border border-red-500/35 bg-[#08192E] p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-red-300">
                <Trash2 className="h-4 w-4" />
              </div>
              <h3 id="delete-modal-title" className="text-base font-semibold text-white">
                Delete Invalid Request?
              </h3>
            </div>
            <button
              type="button"
              onClick={props.onCancel}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close confirmation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            Are you sure you want to permanently delete{' '}
            <span className="font-mono font-medium text-cyan-300">{props.ticketCode}</span>{' '}
            ({props.itemLabel} requested by {props.employeeName})? This action cannot be undone.
          </p>

          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={props.onCancel}
              disabled={props.loading}
              className="rounded-md border border-slate-700 bg-[#051020] px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={props.onConfirm}
              disabled={props.loading}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-60"
            >
              {props.loading ? 'Deleting...' : 'Delete Request'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canSendLive = props.gmailConnected || props.smtpConfigured;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020812]/80 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-modal-title"
        className="w-full max-w-2xl rounded-xl border border-cyan-500/30 bg-[#08192E] p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-300">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3 id="email-modal-title" className="text-base font-semibold text-white">
                {props.title}
              </h3>
              <p className="text-xs text-slate-400">{props.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={props.onCancel}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close confirmation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-3 rounded-md border border-slate-700/80 bg-[#051020] p-4 text-xs">
          <div>
            <span className="font-medium text-slate-400">To: </span>
            <span className="font-mono text-cyan-200 break-all">
              {props.emailDraft.recipients.join(', ')}
            </span>
          </div>
          <div>
            <span className="font-medium text-slate-400">Subject: </span>
            <span className="font-medium text-white">{props.emailDraft.subject}</span>
          </div>
          <div className="border-t border-slate-700/80 pt-2.5">
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 leading-relaxed max-h-56 overflow-y-auto">
              {props.emailDraft.body}
            </pre>
          </div>
        </div>

        {!props.gmailConnected && (
          <div className="mt-4 flex flex-col gap-3 rounded-md border border-amber-400/35 bg-amber-950/40 p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-amber-200">
              {props.smtpConfigured
                ? 'Gmail is not connected — server SMTP will be used, or connect Gmail below.'
                : 'Connect your Gmail account to send this email live right now, or confirm to move and log it for later dispatch.'}
            </p>
            <div className="shrink-0">
              <GoogleSignInButton
                onClick={props.onConnectGmail}
                disabled={props.connectingGmail}
                label={props.connectingGmail ? 'Connecting...' : 'Connect Gmail'}
              />
            </div>
          </div>
        )}

        {props.gmailConnected && props.gmailEmail && (
          <p className="mt-3 text-xs text-emerald-300">
            Sending via connected Gmail account:{' '}
            <span className="font-medium text-white">{props.gmailEmail}</span>
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={props.onCancel}
            disabled={props.loading}
            className="rounded-md border border-slate-700 bg-[#051020] px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={props.onConfirm}
            disabled={props.loading}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {props.loading
              ? 'Processing...'
              : canSendLive
                ? 'Confirm Move & Send Email'
                : 'Confirm Move & Log Email'}
          </button>
        </div>
      </div>
    </div>
  );
};
