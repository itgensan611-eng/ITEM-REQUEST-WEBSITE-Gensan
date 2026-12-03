import React, { useEffect, useState } from 'react';
import { CheckCircle2, ArrowRight, RotateCcw, LogOut } from 'lucide-react';
import type { User } from 'firebase/auth';
import { api } from '../lib/api';
import { getDisplayItemName } from '../lib/emailTemplates';
import {
  formatFirebaseAuthError,
  saveItemRequestToFirestore,
  subscribeMyFirestoreRequests,
  type FirestoreSyncedRequest,
} from '../lib/firebase';
import { ITEM_REQUEST_OPTIONS, STAGES, type ItemRequest } from '../types';

const INPUT_CLASS =
  'mt-1.5 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25';

interface PublicRequestFormProps {
  firebaseUser?: User | null;
  authReady?: boolean;
  onGoogleSignIn?: () => Promise<void>;
  onGoogleSignOut?: () => Promise<void>;
}

export const PublicRequestForm: React.FC<PublicRequestFormProps> = ({
  firebaseUser = null,
  authReady = false,
  onGoogleSignIn,
  onGoogleSignOut,
}) => {
  const [department, setDepartment] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [employeeEmail, setEmployeeEmail] = useState('');
  const [itemRequest, setItemRequest] = useState<string>('Monitor');
  const [itemRequestOther, setItemRequestOther] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [requestDetails, setRequestDetails] = useState('');
  const [dateNeeded, setDateNeeded] = useState('');
  const [checkedByIt, setCheckedByIt] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRequest, setSubmittedRequest] = useState<ItemRequest | null>(null);
  const [formResetKey, setFormResetKey] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);

  const [myRequests, setMyRequests] = useState<FirestoreSyncedRequest[]>([]);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncError, setSyncError] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setMyRequests([]);
      return;
    }
    setSyncError('');
    const unsubscribe = subscribeMyFirestoreRequests(
      firebaseUser.uid,
      (items) => setMyRequests(items),
      (err) => setSyncError(err.message)
    );
    return () => unsubscribe();
  }, [authReady, firebaseUser]);

  const clearFormFields = () => {
    setDepartment('');
    setEmployeeName('');
    setEmployeeEmail('');
    setItemRequest('Monitor');
    setItemRequestOther('');
    setQuantity(1);
    setRequestDetails('');
    setDateNeeded('');
    setCheckedByIt('');
    setError('');
    setFormResetKey((prev) => prev + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!department.trim()) {
      setError('Please enter your Department / Campaign.');
      return;
    }
    if (!employeeName.trim()) {
      setError('Please enter the name of the requesting employee.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employeeEmail.trim())) {
      setError('Please enter a valid employee email address.');
      return;
    }
    if (itemRequest === 'Others' && !itemRequestOther.trim()) {
      setError('Please specify the requested item in the Others field.');
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setError('Quantity must be at least 1.');
      return;
    }
    if (requestDetails.trim().length < 3) {
      setError('Please enter details of the request (station/area and reason).');
      return;
    }
    if (!dateNeeded) {
      setError('Please select the Date needed.');
      return;
    }

    setSubmitting(true);
    try {
      const { request } = await api.submitPublicRequest({
        department: department.trim(),
        employeeName: employeeName.trim(),
        employeeEmail: employeeEmail.trim(),
        itemRequest,
        itemRequestOther: itemRequest === 'Others' ? itemRequestOther.trim() : '',
        quantity,
        requestDetails: requestDetails.trim(),
        dateNeeded,
        checkedByIt: checkedByIt.trim(),
      });
      if (firebaseUser) {
        await saveItemRequestToFirestore(firebaseUser, request).catch(() => {
          // Primary server submission already succeeded
        });
      }
      clearFormFields();
      setSubmittedRequest(request);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {submittedRequest && (
        <div
          role="status"
          className="mb-6 rounded-xl border border-emerald-400/40 bg-[#08192E]/90 p-6 backdrop-blur-md"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-400/40 bg-emerald-500/15 text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-mono text-xs font-medium text-emerald-300 tabular-nums">
                  {submittedRequest.ticketCode} · Inbox
                </p>
                <h2 className="mt-0.5 text-lg font-semibold text-white">
                  IT Item Request Submitted
                </h2>
                <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                  Logged for <span className="font-medium text-white">{submittedRequest.employeeName}</span>{' '}
                  ({getDisplayItemName(submittedRequest)} × {submittedRequest.quantity}). Confirmation email
                  will be sent to{' '}
                  <span className="font-medium text-white">{submittedRequest.employeeEmail}</span>{' '}
                  once deployment is completed.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSubmittedRequest(null)}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-cyan-500/35 bg-[#091D38] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-400/50 hover:text-white whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Dismiss
            </button>
          </div>
        </div>
      )}
      {/* BPO Brand Header Panel */}
      <div className="relative mb-6 overflow-hidden rounded-xl border border-cyan-500/25 bg-[#08192E]/90 p-6 backdrop-blur-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-20"
          style={{
            backgroundImage:
              "url('/assets/aistudio/LOGO_IT_2025_Transparent.png_2K_20261015040545_741c6ff6.jpg')",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061325]/95 via-[#071A33]/85 to-[#061325]/95"
        />

        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-emerald-400/60 bg-white p-1 shadow-lg shadow-cyan-950/60">
              {!logoFailed ? (
                <img
                  src="/assets/aistudio/LOGO_IT_2025_Transparent_83b8ea51.png"
                  alt="IT Department Gensan"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="font-display text-sm font-bold text-[#0F4C81]">IT</span>
              )}
            </div>
            <div>
              <p className="text-xs font-medium tracking-wide text-emerald-300">
                One Team · One Network · One Vision
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white text-balance sm:text-3xl">
                Online IT Item Request
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-slate-300 leading-relaxed">
                Request workstations, peripherals, cables, or hardware replacements for BPO
                production floors. Submissions route straight into the IT Inbox queue.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Request Form */}
      <form
        key={formResetKey}
        onSubmit={handleSubmit}
        autoComplete="off"
        noValidate
        className="rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-6 backdrop-blur-md sm:p-8"
      >
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-md border border-red-500/40 bg-red-950/60 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="req-department"
              className="block text-sm font-medium text-slate-200"
            >
              Department / Campaign <span className="text-rose-400">*</span>
            </label>
            <input
              id="req-department"
              type="text"
              required
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g. Operations, Sales Campaign"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="req-employee-name"
              className="block text-sm font-medium text-slate-200"
            >
              Name of the requesting employee <span className="text-rose-400">*</span>
            </label>
            <input
              id="req-employee-name"
              type="text"
              required
              value={employeeName}
              onChange={(e) => setEmployeeName(e.target.value)}
              placeholder="Full name"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="req-email"
              className="block text-sm font-medium text-slate-200"
            >
              Email <span className="text-rose-400">*</span>
            </label>
            <input
              id="req-email"
              type="email"
              required
              value={employeeEmail}
              onChange={(e) => setEmployeeEmail(e.target.value)}
              placeholder="employee@sixelevencenter.com"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="req-item"
              className="block text-sm font-medium text-slate-200"
            >
              Item Request <span className="text-rose-400">*</span>
            </label>
            <select
              id="req-item"
              value={itemRequest}
              onChange={(e) => setItemRequest(e.target.value)}
              className={INPUT_CLASS}
            >
              {ITEM_REQUEST_OPTIONS.map((item) => (
                <option key={item} value={item} className="bg-[#051020] text-slate-100">
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="req-qty"
              className="block text-sm font-medium text-slate-200"
            >
              Quantity <span className="text-rose-400">*</span>
            </label>
            <input
              id="req-qty"
              type="number"
              min={1}
              max={500}
              required
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value || '1', 10)))}
              className={`${INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>

          {itemRequest === 'Others' && (
            <div className="sm:col-span-2">
              <label
                htmlFor="req-other"
                className="block text-sm font-medium text-slate-200"
              >
                Specify Item (Others) <span className="text-rose-400">*</span>
              </label>
              <input
                id="req-other"
                type="text"
                required
                value={itemRequestOther}
                onChange={(e) => setItemRequestOther(e.target.value)}
                placeholder="Enter specific hardware, cable, or peripheral"
                className={INPUT_CLASS}
              />
            </div>
          )}

          <div className="sm:col-span-2">
            <label
              htmlFor="req-details"
              className="block text-sm font-medium text-slate-200"
            >
              Details of the request <span className="text-rose-400">*</span>
            </label>
            <p className="mt-0.5 text-xs text-slate-400">
              Include Station or Area and specific reason (e.g. B1 Setup dual monitor, G1 replace defective mouse).
            </p>
            <textarea
              id="req-details"
              rows={5}
              required
              value={requestDetails}
              onChange={(e) => setRequestDetails(e.target.value)}
              placeholder={`Reason STATION or AREA - ITEM REQUEST Details\n\nB1 Setup dual monitor\nG1 replace defective mouse\nA10 Setup Nvision monitor\nQ1 Replace Defective monitor`}
              className="mt-1.5 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
            />
          </div>

          <div>
            <label
              htmlFor="req-date-needed"
              className="block text-sm font-medium text-slate-200"
            >
              Date needed <span className="text-rose-400">*</span>
            </label>
            <input
              id="req-date-needed"
              type="date"
              required
              value={dateNeeded}
              onChange={(e) => setDateNeeded(e.target.value)}
              className={`${INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>

          <div>
            <label
              htmlFor="req-checked-it"
              className="block text-sm font-medium text-slate-200"
            >
              Check by IT
            </label>
            <input
              id="req-checked-it"
              type="text"
              value={checkedByIt}
              onChange={(e) => setCheckedByIt(e.target.value)}
              placeholder="IT personnel name (if pre-checked)"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="mt-7 flex flex-col gap-4 border-t border-cyan-500/20 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-400">
            Submitted requests route directly to the IT Inbox queue.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {submitting ? 'Submitting...' : 'Submit Item Request'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>

      {/* Optional Google Sign-In & Firestore Request History (never blocks public access) */}
      <div className="mt-6 rounded-xl border border-cyan-500/20 bg-[#08192E]/90 p-5 backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              {firebaseUser ? 'My Synced IT Requests' : 'Track Your Submitted Requests'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              {firebaseUser
                ? `Signed in as ${firebaseUser.displayName || firebaseUser.email}. Requests submitted while signed in are saved to your account.`
                : 'Optional: Sign in with Google to save and view a personal log of your submitted IT item requests.'}
            </p>
          </div>

          {firebaseUser ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={async () => {
                if (!onGoogleSignOut) return;
                setAuthBusy(true);
                try {
                  await onGoogleSignOut();
                } finally {
                  setAuthBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600/80 bg-[#0A1E38] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/60 hover:text-white whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out Google
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy || !onGoogleSignIn}
              onClick={async () => {
                if (!onGoogleSignIn) return;
                setAuthBusy(true);
                setSyncError('');
                try {
                  await onGoogleSignIn();
                } catch (err) {
                  setSyncError(
                    formatFirebaseAuthError(err, 'Google Sign-In cancelled.')
                  );
                } finally {
                  setAuthBusy(false);
                }
              }}
              className="gsi-material-button shrink-0"
            >
              <span className="gsi-material-button-content-wrapper">
                <svg className="gsi-material-button-icon" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
              </span>
            </button>
          )}
        </div>

        {syncError && (
          <p className="mt-3 text-xs text-red-300">{syncError}</p>
        )}

        {firebaseUser && myRequests.length > 0 && (
          <div className="mt-4 divide-y divide-cyan-500/15 border-t border-cyan-500/20 pt-3">
            {myRequests.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                    {item.ticketCode}
                  </span>
                  <span className="mx-2 text-slate-500">·</span>
                  <span className="font-medium text-white">
                    {item.itemRequest === 'Others' && item.itemRequestOther
                      ? item.itemRequestOther
                      : item.itemRequest}{' '}
                    × {item.quantity}
                  </span>
                  <p className="mt-0.5 truncate text-slate-400">{item.requestDetails}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono text-cyan-200 tabular-nums">
                  <span>{item.dateNeeded}</span>
                  <span className="text-emerald-300">
                    {STAGES.find((s) => s.id === item.stage)?.label || item.stage}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {firebaseUser && myRequests.length === 0 && !syncError && (
          <p className="mt-3 border-t border-cyan-500/15 pt-3 text-xs text-slate-400">
            No synced requests saved under this Google account yet. Submit the form above to record one.
          </p>
        )}
      </div>
    </div>
  );
};
