import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import Table from '../../components/Table';
import { formatMoney, formatQuantity } from '../../lib/formatters';
import {
  useConfirmSituationMutation,
  useLogSiteProgressMutation,
  useProgressQuery,
} from './progressApi';

const PROGRESS_TABS = [
  { key: 'lots', label: 'Lot progress' },
  { key: 'situations', label: 'Situations de travaux' },
  { key: 'daily_log', label: 'Daily site log' },
];

const STATUS_BADGE = {
  on_track: { tone: 'success', label: 'En cours · Normal' },
  at_risk: { tone: 'danger', label: 'Retard signalé' },
  pending_certification: { tone: 'warning', label: 'À certifier' },
  certified: { tone: 'success', label: 'Certifiée' },
  rejected: { tone: 'danger', label: 'Rejetée' },
};

const SAMPLE_PROGRESS_ERROR = {
  error: {
    code: 'SITUATION_LEDGER_LOCKED',
    message: 'Unable to retrieve WBS progress and Situations de travaux.',
    fields: {
      situation_id: 'Monthly valuation reconciliation in progress.',
    },
  },
};

export default function ProgressPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'lots';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  const [logOpen, setLogOpen] = useState(false);
  const [logForm, setLogForm] = useState({
    lotId: 'lot-02',
    quantityDone: '',
    crewCount: '24',
    note: '',
  });
  const [formError, setFormError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useProgressQuery({
    projectId,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const logProgress = useLogSiteProgressMutation();
  const confirmSituation = useConfirmSituationMutation();

  const lots = data?.lots || [];
  const situations = data?.situations || [];
  const logs = data?.logs || [];

  const kpis = useMemo(() => {
    const totalContract = lots.reduce((sum, l) => sum + Number(l.contractAmount || 0), 0);
    const totalExecuted = lots.reduce((sum, l) => sum + Number(l.executedAmount || 0), 0);
    const avgPct =
      lots.length > 0
        ? Math.round(lots.reduce((sum, l) => sum + Number(l.progressPct || 0), 0) / lots.length)
        : 0;
    const pendingVal = situations
      .filter((s) => s.status === 'pending_certification')
      .reduce((sum, s) => sum + Number(s.netPayableDzd || 0), 0);
    return { totalContract, totalExecuted, avgPct, pendingVal };
  }, [lots, situations]);

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  async function handleLogSubmit(e) {
    e.preventDefault();
    setFormError('');
    const qty = Number(logForm.quantityDone);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormError('Executed quantity must be a positive numeric(14,3) value.');
      return;
    }
    if (!logForm.note.trim()) {
      setFormError('Site observation note is required.');
      return;
    }
    try {
      await logProgress.mutateAsync({
        projectId,
        lotId: logForm.lotId,
        quantityDone: Number(qty.toFixed(3)),
        crewCount: Number(logForm.crewCount || 18),
        note: logForm.note.trim(),
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to log site progress.');
      return;
    }
    setLogOpen(false);
    setLogForm({ lotId: lots[0]?.id || 'lot-02', quantityDone: '', crewCount: '24', note: '' });
  }

  async function handleConfirmSituation() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmSituation.mutateAsync({
        situationId: confirmTarget.row.id,
        action: confirmTarget.action,
        notes: confirmNotes,
      });
      setConfirmTarget(null);
      setConfirmNotes('');
    } catch (err) {
      setConfirmError(err?.message || 'Unable to confirm situation.');
    }
  }

  function handleExportCsv() {
    const headers = ['Lot', 'Contract (DZD)', 'Executed (DZD)', 'Quantity Done', 'Progress %'];
    const rows = lots.map((l) => [
      l.name,
      formatMoney(l.contractAmount),
      formatMoney(l.executedAmount),
      formatQuantity(l.executedQty, l.unit),
      `${l.progressPct}%`,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `site-progress-${projectId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const lotColumns = [
    {
      key: 'lot',
      label: 'WBS Lot',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
            {row.code}
          </span>
          <div>
            <div className="font-semibold text-slate-900">{row.name}</div>
            <div className="text-xs text-slate-500">Chef de lot: {row.lead}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      label: 'Executed / Planned',
      align: 'right',
      render: (row) => (
        <span className="text-xs font-medium text-slate-700 tabular-nums">
          {formatQuantity(row.executedQty, row.unit)} / {formatQuantity(row.plannedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'executedAmount',
      label: 'Executed Value (DZD)',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.executedAmount)}
        </span>
      ),
    },
    {
      key: 'progress',
      label: 'Physical %',
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${
                row.status === 'at_risk' ? 'bg-rose-600' : 'bg-teal-600'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, row.progressPct))}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-slate-700 tabular-nums">
            {row.progressPct}%
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.on_track;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
  ];

  const situationColumns = [
    {
      key: 'reference',
      label: 'Situation',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">
            {row.reference} · {row.period}
          </div>
          <div className="text-xs text-slate-500">{row.lotName}</div>
        </div>
      ),
    },
    {
      key: 'grossHt',
      label: 'Montant HT',
      align: 'right',
      render: (row) => (
        <span className="text-slate-700 tabular-nums">{formatMoney(row.grossHt)}</span>
      ),
    },
    {
      key: 'retenue',
      label: 'Retenue 10%',
      align: 'right',
      render: (row) => (
        <span className="text-slate-600 tabular-nums">-{formatMoney(row.retenueGarantie)}</span>
      ),
    },
    {
      key: 'netPayableDzd',
      label: 'Net à payer (TTC 19%)',
      align: 'right',
      render: (row) => (
        <span className="font-bold text-slate-900 tabular-nums">
          {formatMoney(row.netPayableDzd)}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.pending_certification;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) =>
        row.status === 'pending_certification' ? (
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmTarget({ row, action: 'reject' })}
            >
              Reject
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setConfirmTarget({ row, action: 'certify' })}
            >
              Certify
            </Button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {row.status === 'certified' ? 'Certifiée' : 'Rejetée'}
          </span>
        ),
    },
  ];

  const logColumns = [
    {
      key: 'date',
      label: 'Date',
      render: (row) => <span className="text-xs font-semibold text-slate-700 tabular-nums">{row.date}</span>,
    },
    {
      key: 'lotName',
      label: 'Lot & Observation',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900">{row.lotName}</div>
          <div className="text-xs text-slate-500">{row.note}</div>
        </div>
      ),
    },
    {
      key: 'crew',
      label: 'Effectif',
      align: 'right',
      render: (row) => <span className="text-slate-700 tabular-nums">{row.crewCount} ouvriers</span>,
    },
    {
      key: 'qty',
      label: 'Quantité réalisée',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.quantityDone, row.unit)}
        </span>
      ),
    },
  ];

  const activeConfig = (() => {
    if (activeTab === 'situations') return { columns: situationColumns, rows: situations };
    if (activeTab === 'daily_log') return { columns: logColumns, rows: logs };
    return { columns: lotColumns, rows: lots };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_PROGRESS_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            Progress &amp; Situations de Travaux
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Track physical WBS advancement, daily site output, and certified DZD billing situations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col">
            <span className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Preview State
            </span>
            <div className="relative">
              <select
                aria-label="Preview state"
                value={previewState}
                onChange={(e) => setPreviewState(e.target.value)}
                className="h-10 min-w-[124px] appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm font-medium text-slate-700 shadow-2xs focus:border-teal-700 focus:outline-none cursor-pointer"
              >
                <option value="list">List</option>
                <option value="loading">Loading</option>
                <option value="empty">Empty</option>
                <option value="error">Error</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          <Button
            variant="primary"
            className="mt-4 sm:mt-0 min-h-[48px] sm:min-h-[40px]"
            onClick={() => {
              setFormError('');
              setLogForm((prev) => ({
                ...prev,
                lotId: lots.some((l) => l.id === prev.lotId) ? prev.lotId : lots[0]?.id || prev.lotId,
              }));
              setLogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Log daily progress
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Contract Scope
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.totalContract)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Cumulative Executed Value
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.totalExecuted)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Average Lot Completion
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.avgPct}%
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Pending Situation Certification
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.pendingVal)}
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {PROGRESS_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => updateParam('tab', tab.key)}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-2 border-b-2 py-3.5 text-sm transition-colors cursor-pointer ${
                  isActive
                    ? 'border-slate-900 font-semibold text-slate-900'
                    : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                {tab.key === 'lots' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.total ?? lots.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <Input
              icon={Search}
              placeholder="Search lots, situations..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search site progress"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              className="min-h-[44px] sm:min-h-[40px]"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-500" />
              Filters
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Export site progress CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Lot status:</span>
            {[
              { key: 'all', label: 'All lots' },
              { key: 'on_track', label: 'En cours' },
              { key: 'at_risk', label: 'Retard signalé' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => updateParam('status', opt.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === opt.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <Table
          columns={activeConfig.columns}
          data={effectiveRows}
          isLoading={effectiveLoading}
          error={effectiveError}
          onRetry={() => {
            setPreviewState('list');
            refetch();
          }}
          emptyTitle="No progress records found"
          emptyDescription="Reset your search filters or log a daily site advancement entry."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset progress view
            </Button>
          }
          renderMobileCard={(row) => {
            if (activeTab === 'situations') {
              const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.pending_certification;
              return (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 tabular-nums">
                        {row.reference} · {row.period}
                      </div>
                      <div className="text-xs text-slate-500">{row.lotName}</div>
                    </div>
                    <Badge tone={cfg.tone} dot>
                      {cfg.label}
                    </Badge>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
                    <span className="text-slate-500">Net à payer TTC</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatMoney(row.netPayableDzd)}
                    </span>
                  </div>
                  {row.status === 'pending_certification' && (
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        className="flex-1 min-h-[48px]"
                        onClick={() => setConfirmTarget({ row, action: 'reject' })}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        className="flex-1 min-h-[48px]"
                        onClick={() => setConfirmTarget({ row, action: 'certify' })}
                      >
                        Certify
                      </Button>
                    </div>
                  )}
                </div>
              );
            }

            if (activeTab === 'daily_log') {
              return (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm font-semibold text-slate-900">
                    <span>{row.lotName}</span>
                    <span className="tabular-nums">{formatQuantity(row.quantityDone, row.unit)}</span>
                  </div>
                  <div className="text-xs text-slate-500">{row.note}</div>
                </div>
              );
            }

            const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.on_track;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{row.name}</div>
                    <div className="text-xs text-slate-500">Chef de lot: {row.lead}</div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {cfg.label}
                  </Badge>
                </div>
                <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
                  <span className="text-slate-600 tabular-nums">Avancement: {row.progressPct}%</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatMoney(row.executedAmount)}
                  </span>
                </div>
              </div>
            );
          }}
        />
      </div>

      {/* Log Daily Progress Modal */}
      <Modal
        isOpen={logOpen}
        onClose={() => setLogOpen(false)}
        title="Log daily site progress"
        subtitle="Record executed quantities by WBS lot for monthly Situation de travaux."
        footer={
          <>
            <Button variant="secondary" onClick={() => setLogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="log-progress-form"
              variant="primary"
              loading={logProgress.isPending}
            >
              Save progress log
            </Button>
          </>
        }
      >
        <form id="log-progress-form" onSubmit={handleLogSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">WBS Lot</label>
            <select
              value={logForm.lotId}
              onChange={(e) => setLogForm((f) => ({ ...f, lotId: e.target.value }))}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Executed quantity"
              type="number"
              step="0.001"
              required
              placeholder="45.500"
              inputClassName="tabular-nums"
              value={logForm.quantityDone}
              onChange={(e) => setLogForm((f) => ({ ...f, quantityDone: e.target.value }))}
            />
            <Input
              label="Crew size (ouvriers)"
              type="number"
              min="1"
              inputClassName="tabular-nums"
              value={logForm.crewCount}
              onChange={(e) => setLogForm((f) => ({ ...f, crewCount: e.target.value }))}
            />
          </div>
          <Input
            label="Site observation"
            required
            placeholder="e.g. Coulage dalle R+4 Zone B validé par CTC"
            value={logForm.note}
            onChange={(e) => setLogForm((f) => ({ ...f, note: e.target.value }))}
          />
        </form>
      </Modal>

      {/* Human-Confirmed Situation Certification Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={
          confirmTarget?.action === 'certify'
            ? `Certify Situation ${confirmTarget?.row?.reference}`
            : `Reject Situation ${confirmTarget?.row?.reference}`
        }
        subtitle="Human confirmation is required before releasing Situation de travaux payment."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmTarget?.action === 'reject' ? 'danger' : 'primary'}
              loading={confirmSituation.isPending}
              onClick={handleConfirmSituation}
            >
              {confirmTarget?.action === 'certify'
                ? 'Confirm & certify DZD'
                : 'Confirm rejection'}
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <div className="space-y-4">
            {confirmError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {confirmError}
              </div>
            )}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Montant HT</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatMoney(confirmTarget.row.grossHt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Retenue de garantie (10%)</span>
                <span className="text-slate-700 tabular-nums">
                  -{formatMoney(confirmTarget.row.retenueGarantie)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">TVA (19%)</span>
                <span className="text-slate-700 tabular-nums">
                  +{formatMoney(confirmTarget.row.tva19)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="font-semibold text-slate-700">Net à payer (TTC)</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatMoney(confirmTarget.row.netPayableDzd)}
                </span>
              </div>
            </div>

            <Input
              label="Director / Bureau d'études sign-off note"
              placeholder="PV d'attachement or CTC verification reference..."
              value={confirmNotes}
              onChange={(e) => setConfirmNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
