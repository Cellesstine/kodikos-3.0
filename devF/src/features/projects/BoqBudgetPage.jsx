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
import ActionMenu from '../../components/ActionMenu';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import Table from '../../components/Table';
import { formatMoney, formatQuantity } from '../../lib/formatters';
import {
  useAddBudgetLineMutation,
  useBudgetLinesQuery,
  useConfirmFinancialActionMutation,
} from './projectsApi';

const COST_CONTROL_TABS = [
  { key: 'budget', label: 'Budget' },
  { key: 'boq_items', label: 'BOQ items' },
  { key: 'cost_codes', label: 'Cost codes' },
  { key: 'import_history', label: 'Import history' },
];

const SAMPLE_BOQ_ERROR = {
  error: {
    code: 'BOQ_LEDGER_LOCKED',
    message: 'Cost control ledger is currently reconciling Month-End commitments.',
    fields: {
      cost_code: '05-100 Structural steel commitment batch pending approval.',
    },
  },
};

export default function BoqBudgetPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'budget';
  const searchQuery = searchParams.get('q') || '';
  const statusFilter = searchParams.get('status') || 'all';

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  // Add Budget Line Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newLine, setNewLine] = useState({
    costCode: '',
    budget: '',
    committed: '',
    actual: '',
    eac: '',
    quantity: '',
    unit: 'm3',
  });
  const [formError, setFormError] = useState('');

  // Human-confirmed financial action modal (Approve / Match Resolution)
  const [financialAction, setFinancialAction] = useState(null);
  const [adjustedBudget, setAdjustedBudget] = useState('');
  const [actionNotes, setActionNotes] = useState('');
  const [actionError, setActionError] = useState('');

  const { data, isLoading, error, refetch } = useBudgetLinesQuery({
    projectId,
    search: searchQuery,
    status: statusFilter,
  });

  const addBudgetLine = useAddBudgetLineMutation();
  const confirmFinancialAction = useConfirmFinancialActionMutation();

  const budgetRows = data?.items || [];
  const boqItems = useMemo(() => {
    const items = data?.boqItems || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (b) =>
        b.description.toLowerCase().includes(q) ||
        b.itemCode.toLowerCase().includes(q) ||
        b.costCode.toLowerCase().includes(q)
    );
  }, [data?.boqItems, searchQuery]);

  const importHistory = data?.imports || [];
  const totalBudgetLines = data?.total ?? budgetRows.length;

  const summary = useMemo(() => {
    const totals = budgetRows.reduce(
      (acc, r) => {
        acc.budget += Number(r.budget || 0);
        acc.committed += Number(r.committed || 0);
        acc.actual += Number(r.actual || 0);
        acc.eac += Number(r.eac || 0);
        return acc;
      },
      { budget: 0, committed: 0, actual: 0, eac: 0 }
    );
    return {
      ...totals,
      variance: totals.budget - totals.eac,
    };
  }, [budgetRows]);

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next);
  }

  function handleExportCsv() {
    const headers = ['Cost Code', 'Budget', 'Committed', 'Actual', 'EAC'];
    const rows = budgetRows.map((r) => [
      r.costCode,
      formatMoney(r.budget),
      formatMoney(r.committed),
      formatMoney(r.actual),
      formatMoney(r.eac),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boq-budget-${projectId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCreateBudgetLine(e) {
    e.preventDefault();
    setFormError('');
    if (!newLine.costCode.trim()) {
      setFormError('Cost code is required (e.g. 03-200 Precast Concrete).');
      return;
    }
    const budgetVal = Number(newLine.budget);
    if (!Number.isFinite(budgetVal) || budgetVal <= 0) {
      setFormError('Budget amount must be greater than 0.00.');
      return;
    }

    try {
      await addBudgetLine.mutateAsync({
        projectId,
        costCode: newLine.costCode.trim(),
        budget: Number(budgetVal.toFixed(2)),
        committed: Number(Number(newLine.committed || 0).toFixed(2)),
        actual: Number(Number(newLine.actual || 0).toFixed(2)),
        eac: Number(Number(newLine.eac || budgetVal).toFixed(2)),
        quantity: Number(Number(newLine.quantity || 0).toFixed(3)),
        unit: newLine.unit || 'm3',
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to add budget line.');
      return;
    }

    setAddModalOpen(false);
    setNewLine({
      costCode: '',
      budget: '',
      committed: '',
      actual: '',
      eac: '',
      quantity: '',
      unit: 'm3',
    });
  }

  function openFinancialModal(row, actionType) {
    setFinancialAction({ row, actionType });
    setAdjustedBudget(String(row.eac ?? row.budget ?? ''));
    setActionNotes('');
    setActionError('');
  }

  async function handleConfirmFinancialAction() {
    if (!financialAction) return;
    setActionError('');
    try {
      await confirmFinancialAction.mutateAsync({
        projectId,
        lineId: financialAction.row.id,
        action: financialAction.actionType,
        adjustedBudget: Number(adjustedBudget || 0),
        notes: actionNotes,
      });
      setFinancialAction(null);
    } catch (err) {
      setActionError(err?.message || 'Unable to confirm financial action.');
    }
  }

  const budgetColumns = [
    {
      key: 'costCode',
      label: 'Cost Code',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 font-mono text-xs font-bold text-slate-800 tabular-nums">
            {row.codePrefix}
          </span>
          <span className="font-semibold text-slate-900">{row.costCode}</span>
        </div>
      ),
    },
    {
      key: 'budget',
      label: 'Budget',
      render: (row) => (
        <Badge tone="neutral" dot className="tabular-nums font-semibold">
          {formatMoney(row.budget)}
        </Badge>
      ),
    },
    {
      key: 'committed',
      label: 'Committed',
      render: (row) => (
        <span className="font-medium text-slate-700 tabular-nums">{formatMoney(row.committed)}</span>
      ),
    },
    {
      key: 'actual',
      label: 'Actual',
      render: (row) => (
        <span className="font-medium text-slate-700 tabular-nums">{formatMoney(row.actual)}</span>
      ),
    },
    {
      key: 'eac',
      label: 'EAC',
      render: (row) => {
        const isOver = Number(row.eac) > Number(row.budget);
        return (
          <span
            className={`font-semibold tabular-nums ${
              isOver ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {formatMoney(row.eac)}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <ActionMenu
          ariaLabel={`Cost actions for ${row.costCode}`}
          items={[
            {
              label: 'Approve budget revision',
              onClick: () => openFinancialModal(row, 'approve_revision'),
            },
            {
              label: 'Inspect BOQ quantities',
              onClick: () => updateParam('tab', 'boq_items'),
            },
          ]}
        />
      ),
    },
  ];

  const boqItemColumns = [
    {
      key: 'item',
      label: 'BOQ Item',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900">{row.description}</div>
          <div className="text-xs text-slate-500 tabular-nums">
            {row.itemCode} · {row.costCode}
          </div>
        </div>
      ),
    },
    {
      key: 'quantity',
      label: 'Quantity',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-slate-800 tabular-nums">
          {formatQuantity(row.quantity, row.unit)}
        </span>
      ),
    },
    {
      key: 'unitRate',
      label: 'Unit Rate',
      align: 'right',
      render: (row) => (
        <span className="text-slate-600 tabular-nums">{formatMoney(row.unitRate)}</span>
      ),
    },
    {
      key: 'totalAmount',
      label: 'Total',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.totalAmount)}
        </span>
      ),
    },
    {
      key: 'matchStatus',
      label: '3-Way Match',
      render: (row) => {
        if (row.matchStatus === 'matched') {
          return (
            <Badge tone="success" dot>
              Matched
            </Badge>
          );
        }
        if (row.matchStatus === 'variance_flagged') {
          return (
            <Badge tone="danger" dot>
              Variance
            </Badge>
          );
        }
        return (
          <Badge tone="warning" dot>
            Pending approval
          </Badge>
        );
      },
    },
    {
      key: 'resolve',
      label: '',
      align: 'right',
      render: (row) =>
        row.matchStatus === 'matched' ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified
          </span>
        ) : row.invoiceId ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openFinancialModal(row, 'resolve_match')}
          >
            Resolve match
          </Button>
        ) : (
          <span className="text-xs text-slate-400">Awaiting invoice</span>
        ),
    },
  ];

  const costCodeColumns = [
    ...budgetColumns.slice(0, 2),
    {
      key: 'quantity',
      label: 'BOQ Quantity',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-slate-700 tabular-nums">
          {formatQuantity(row.quantity, row.unit)}
        </span>
      ),
    },
    {
      key: 'variance',
      label: 'Variance (Budget - EAC)',
      align: 'right',
      render: (row) => {
        const diff = Number(row.budget) - Number(row.eac);
        return (
          <span
            className={`font-semibold tabular-nums ${
              diff < 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {formatMoney(diff)}
          </span>
        );
      },
    },
  ];

  const importColumns = [
    {
      key: 'filename',
      label: 'File',
      render: (row) => <span className="font-semibold text-slate-900">{row.filename}</span>,
    },
    {
      key: 'uploadedBy',
      label: 'Uploaded By',
      render: (row) => <span className="text-slate-600">{row.uploadedBy}</span>,
    },
    {
      key: 'rowsCount',
      label: 'Line Items',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-slate-700">{formatQuantity(row.rowsCount)}</span>
      ),
    },
    {
      key: 'totalValue',
      label: 'Imported Value',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.totalValue)}
        </span>
      ),
    },
    {
      key: 'importedAt',
      label: 'Timestamp',
      render: (row) => <span className="text-xs text-slate-500 tabular-nums">{row.importedAt}</span>,
    },
  ];

  const activeTableConfig = (() => {
    if (activeTab === 'boq_items') {
      return { columns: boqItemColumns, rows: boqItems };
    }
    if (activeTab === 'cost_codes') {
      return { columns: costCodeColumns, rows: budgetRows };
    }
    if (activeTab === 'import_history') {
      return { columns: importColumns, rows: importHistory };
    }
    return { columns: budgetColumns, rows: budgetRows };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_BOQ_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeTableConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">BOQ &amp; Budget</h1>
          <p className="mt-1 text-sm text-slate-500">
            Control BOQ quantities, commitments, actuals, and estimate at completion.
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
                className="h-10 min-w-[124px] appearance-none rounded-xl border border-[#CBD5E1] bg-white pl-3.5 pr-9 text-sm font-medium text-slate-700 shadow-2xs focus:border-teal-700 focus:outline-none cursor-pointer"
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
            className="mt-4 sm:mt-0 min-h-[44px] sm:min-h-[40px]"
            onClick={() => {
              setFormError('');
              setAddModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add budget line
          </Button>
        </div>
      </div>

      {/* Cost Control KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Approved Baseline Budget
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(summary.budget)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Committed POs
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(summary.committed)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Actual Certified Cost
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(summary.actual)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Forecast Variance (Budget - EAC)
          </div>
          <div
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              summary.variance < 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {formatMoney(summary.variance)}
          </div>
        </div>
      </div>

      {/* Cost Control Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        {/* Tabs */}
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {COST_CONTROL_TABS.map((tab) => {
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
                {tab.key === 'budget' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {totalBudgetLines}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <Input
              icon={Search}
              placeholder="Search cost control..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search cost control"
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
              aria-label="Export BOQ budget CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Ledger status:</span>
            {[
              { key: 'all', label: 'All lines' },
              { key: 'approved', label: 'Approved' },
              { key: 'over_budget', label: 'Over budget' },
              { key: 'review_required', label: 'Review required' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => updateParam('status', opt.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === opt.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-[#CBD5E1] hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <Table
          columns={activeTableConfig.columns}
          data={effectiveRows}
          isLoading={effectiveLoading}
          error={effectiveError}
          onRetry={() => {
            setPreviewState('list');
            refetch();
          }}
          emptyTitle="No cost control lines found"
          emptyDescription="Add a budget line or adjust your search query to inspect cost codes and commitments."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset cost control filters
            </Button>
          }
          renderMobileCard={(row) => {
            if (activeTab === 'boq_items') {
              return (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.description}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {row.itemCode} · {row.costCode}
                      </div>
                    </div>
                    <Badge tone={row.matchStatus === 'matched' ? 'success' : 'danger'} dot>
                      {row.matchStatus === 'matched' ? 'Matched' : 'Variance'}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F8FAFC] p-3 text-xs">
                    <div>
                      <div className="text-slate-400">Quantity</div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {formatQuantity(row.quantity, row.unit)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400">Total</div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {formatMoney(row.totalAmount)}
                      </div>
                    </div>
                  </div>
                  {row.invoiceId && row.matchStatus !== 'matched' && (
                    <Button
                      variant="secondary"
                      className="w-full min-h-[48px]"
                      onClick={() => openFinancialModal(row, 'resolve_match')}
                    >
                      Resolve 3-Way Match
                    </Button>
                  )}
                </div>
              );
            }

            if (activeTab === 'import_history') {
              return (
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-slate-900">{row.filename}</div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{row.uploadedBy}</span>
                    <span className="font-semibold text-slate-800 tabular-nums">
                      {formatMoney(row.totalValue)}
                    </span>
                  </div>
                </div>
              );
            }

            const isOver = Number(row.eac) > Number(row.budget);
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 font-mono text-xs font-bold text-slate-800 tabular-nums">
                      {row.codePrefix}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{row.costCode}</span>
                  </div>
                  <Badge tone="neutral" dot className="tabular-nums">
                    {formatMoney(row.budget)}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#F8FAFC] p-3 text-xs">
                  <div>
                    <div className="text-slate-400">Committed</div>
                    <div className="font-medium text-slate-800 tabular-nums">
                      {formatMoney(row.committed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Actual</div>
                    <div className="font-medium text-slate-800 tabular-nums">
                      {formatMoney(row.actual)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-400">EAC</div>
                    <div
                      className={`font-semibold tabular-nums ${
                        isOver ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatMoney(row.eac)}
                    </div>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  className="w-full min-h-[48px]"
                  onClick={() => openFinancialModal(row, 'approve_revision')}
                >
                  Review &amp; Confirm Budget Action
                </Button>
              </div>
            );
          }}
        />
      </div>

      {/* Add Budget Line Modal */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add budget line"
        subtitle="Register a new cost code allocation into the project BOQ ledger."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-budget-line-form"
              variant="primary"
              loading={addBudgetLine.isPending}
            >
              Confirm &amp; add budget line
            </Button>
          </>
        }
      >
        <form id="add-budget-line-form" onSubmit={handleCreateBudgetLine} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Cost code & description"
            required
            placeholder="e.g. 07-100 Waterproofing"
            value={newLine.costCode}
            onChange={(e) => setNewLine((s) => ({ ...s, costCode: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Baseline budget (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="450000.00"
              inputClassName="tabular-nums"
              value={newLine.budget}
              onChange={(e) => setNewLine((s) => ({ ...s, budget: e.target.value }))}
            />
            <Input
              label="Committed (DZD)"
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              inputClassName="tabular-nums"
              value={newLine.committed}
              onChange={(e) => setNewLine((s) => ({ ...s, committed: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Actual (DZD)"
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              inputClassName="tabular-nums"
              value={newLine.actual}
              onChange={(e) => setNewLine((s) => ({ ...s, actual: e.target.value }))}
            />
            <Input
              label="Estimate at completion (DZD)"
              type="number"
              step="0.01"
              min="0"
              placeholder="450000.00"
              inputClassName="tabular-nums"
              value={newLine.eac}
              onChange={(e) => setNewLine((s) => ({ ...s, eac: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="BOQ quantity"
              type="number"
              step="0.001"
              min="0"
              placeholder="1250.000"
              inputClassName="tabular-nums"
              value={newLine.quantity}
              onChange={(e) => setNewLine((s) => ({ ...s, quantity: e.target.value }))}
            />
            <Input
              label="Unit"
              placeholder="m3"
              value={newLine.unit}
              onChange={(e) => setNewLine((s) => ({ ...s, unit: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Human-Confirmed Financial Action Modal */}
      <Modal
        isOpen={Boolean(financialAction)}
        onClose={() => setFinancialAction(null)}
        title={
          financialAction?.actionType === 'reject_variance'
            ? 'Confirm EAC variance rejection'
            : financialAction?.actionType === 'resolve_match'
              ? 'Confirm 3-way match resolution'
              : 'Confirm budget revision approval'
        }
        subtitle={
          financialAction
            ? `${financialAction.row.costCode || financialAction.row.description}`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setFinancialAction(null)}>
              Cancel
            </Button>
            <Button
              variant={financialAction?.actionType === 'reject_variance' ? 'danger' : 'primary'}
              loading={confirmFinancialAction.isPending}
              onClick={handleConfirmFinancialAction}
            >
              {financialAction?.actionType === 'reject_variance'
                ? 'Confirm rejection'
                : financialAction?.actionType === 'resolve_match'
                  ? 'Confirm match resolution'
                  : 'Approve financial revision'}
            </Button>
          </>
        }
      >
        {financialAction && (
          <div className="space-y-4">
            {actionError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {actionError}
              </div>
            )}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Current Baseline / Value</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatMoney(financialAction.row.budget ?? financialAction.row.totalAmount)}
                </span>
              </div>
              {financialAction.row.eac !== undefined && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Current EAC</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    {formatMoney(financialAction.row.eac)}
                  </span>
                </div>
              )}
              {financialAction.row.quantity !== undefined && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Quantity</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatQuantity(financialAction.row.quantity, financialAction.row.unit)}
                  </span>
                </div>
              )}
            </div>

            {financialAction.actionType === 'approve_revision' && (
              <Input
                label="Approved revised budget (DZD)"
                type="number"
                step="0.01"
                inputClassName="tabular-nums"
                value={adjustedBudget}
                onChange={(e) => setAdjustedBudget(e.target.value)}
              />
            )}

            <Input
              label="Human approval notes (required for audit trail)"
              placeholder="Explain approval, rejection, or match resolution decision..."
              value={actionNotes}
              onChange={(e) => setActionNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
