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
  useConfirmProcurementActionMutation,
  useCreatePurchaseRequestMutation,
  useProcurementQuery,
} from './procurementApi';

const PROCUREMENT_TABS = [
  { key: 'requests', label: 'Purchase requests' },
  { key: 'orders', label: 'Purchase orders' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'receipts', label: 'Receipts' },
  { key: 'invoices', label: 'Invoices' },
];

const STATUS_CONFIG = {
  awaiting_approval: { tone: 'warning', label: 'Awaiting approval' },
  pending: { tone: 'warning', label: 'Pending approval' },
  part_received: { tone: 'blue', label: 'Part received' },
  draft: { tone: 'neutral', label: 'Draft' },
  approved: { tone: 'success', label: 'Approved' },
  received: { tone: 'success', label: 'Received' },
  verified: { tone: 'success', label: 'Verified' },
  rejected: { tone: 'danger', label: 'Rejected' },
  matched: { tone: 'success', label: '3-Way Matched' },
  price_variance: { tone: 'danger', label: 'Price variance' },
};

const SAMPLE_PROCUREMENT_ERROR = {
  error: {
    code: 'PROCUREMENT_LEDGER_UNAVAILABLE',
    message: 'Unable to synchronize source-to-pay ledger with ERP.',
    fields: {
      purchase_order: '3-way match validation service returned HTTP 503.',
    },
  },
};

export default function ProcurementPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'requests';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  // Create request modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newRequest, setNewRequest] = useState({
    subject: '',
    costCode: '03-100 Concrete',
    quantity: '',
    unit: 't',
    value: '',
    neededBy: '18 Jun',
  });
  const [formError, setFormError] = useState('');

  // Human-confirmed financial modal state
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useProcurementQuery({
    projectId,
    tab: activeTab,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const createRequest = useCreatePurchaseRequestMutation();
  const confirmAction = useConfirmProcurementActionMutation();

  const requests = data?.requests || [];
  const orders = data?.orders || [];
  const approvals = data?.approvals || [];
  const receipts = data?.receipts || [];
  const invoices = data?.invoices || [];

  const kpis = useMemo(() => {
    const openCommitments = requests.reduce((sum, r) => sum + Number(r.value || 0), 0);
    const awaitingCount = approvals.filter((a) => a.status === 'pending').length;
    const partReceivedCount = orders.filter((o) => o.status === 'part_received').length;
    const varianceExposure = invoices.reduce((sum, inv) => sum + Number(inv.varianceAmount || 0), 0);
    return { openCommitments, awaitingCount, partReceivedCount, varianceExposure };
  }, [requests, approvals, orders, invoices]);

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

  function openConfirmation(row, actionType, title, amount) {
    setConfirmTarget({ row, actionType, title, amount });
    setConfirmNotes('');
    setConfirmError('');
  }

  async function handleConfirmSubmit() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmAction.mutateAsync({
        itemId: confirmTarget.row.id,
        reference: confirmTarget.row.reference || confirmTarget.row.invoiceNumber,
        action: confirmTarget.actionType,
        notes: confirmNotes,
      });
      setConfirmTarget(null);
      setConfirmNotes('');
    } catch (err) {
      setConfirmError(err?.message || 'Unable to complete procurement action.');
    }
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setFormError('');
    const parsedVal = Number(newRequest.value);
    const parsedQty = Number(newRequest.quantity);
    if (!newRequest.subject.trim()) {
      setFormError('Package / supplier description is required.');
      return;
    }
    if (!Number.isFinite(parsedVal) || parsedVal <= 0) {
      setFormError('Estimated value must be a positive numeric(14,2) amount.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Quantity must be a positive numeric(14,3) value.');
      return;
    }
    try {
      await createRequest.mutateAsync({
        projectId,
        subject: newRequest.subject.trim(),
        costCode: newRequest.costCode,
        quantity: Number(parsedQty.toFixed(3)),
        unit: newRequest.unit || 't',
        value: Number(parsedVal.toFixed(2)),
        neededBy: newRequest.neededBy || '18 Jun',
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to create purchase request.');
      return;
    }
    setCreateOpen(false);
    setNewRequest({
      subject: '',
      costCode: '03-100 Concrete',
      quantity: '',
      unit: 't',
      value: '',
      neededBy: '18 Jun',
    });
  }

  function handleExportCsv() {
    const headers = ['Reference', 'Supplier / Request', 'Status', 'Value', 'Needed By'];
    const rows = requests.map((r) => [
      r.reference,
      r.subject,
      STATUS_CONFIG[r.status]?.label || r.status,
      formatMoney(r.value),
      r.neededBy,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `procurement-${activeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const requestColumns = [
    {
      key: 'reference',
      label: 'Reference',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
            {row.docType}
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">{row.reference}</span>
        </div>
      ),
    },
    {
      key: 'subject',
      label: 'Supplier / Request',
      render: (row) => (
        <Badge tone="neutral" dot>
          {row.subject}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.draft;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'value',
      label: 'Value',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.value)}</span>
      ),
    },
    {
      key: 'neededBy',
      label: 'Needed by',
      render: (row) => <span className="text-slate-600 tabular-nums">{row.neededBy}</span>,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) =>
        ['awaiting_approval', 'draft'].includes(row.status) ? (
          <ActionMenu
            ariaLabel={`Actions for ${row.reference}`}
            items={[
              {
                label: 'Approve commitment',
                tone: 'success',
                onClick: () =>
                  openConfirmation(row, 'approve', `Approve ${row.reference}`, row.value),
              },
              {
                label: 'Reject request',
                tone: 'danger',
                onClick: () =>
                  openConfirmation(row, 'reject', `Reject ${row.reference}`, row.value),
              },
            ]}
          />
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 capitalize">
            {STATUS_CONFIG[row.status]?.label || row.status}
          </span>
        ),
    },
  ];

  const orderColumns = [
    {
      key: 'reference',
      label: 'PO Reference',
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 font-mono text-xs font-bold text-slate-800">
            PO
          </span>
          <div>
            <div className="font-semibold text-slate-900 tabular-nums">{row.reference}</div>
            <div className="text-xs text-slate-500">{row.costCode}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'supplier',
      label: 'Supplier',
      render: (row) => <span className="font-medium text-slate-800">{row.supplier}</span>,
    },
    {
      key: 'qty',
      label: 'Ordered / Received',
      render: (row) => (
        <span className="text-xs text-slate-700 tabular-nums">
          {formatQuantity(row.receivedQty, row.unit)} / {formatQuantity(row.orderedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'value',
      label: 'PO Value',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.value)}</span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.approved;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'action',
      label: '',
      align: 'right',
      render: (row) =>
        row.status === 'received' || row.status === 'closed' ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Complete
          </span>
        ) : row.status === 'pending' || row.status === 'draft' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              openConfirmation(row, 'approve', `Approve PO ${row.reference}`, row.value)
            }
          >
            Approve PO
          </Button>
        ) : ['approved', 'sent', 'part_received'].includes(row.status) ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              openConfirmation(row, 'record_receipt', `Confirm full receipt for ${row.reference}`, row.value)
            }
          >
            Log receipt
          </Button>
        ) : (
          <span className="text-xs font-medium text-slate-500 capitalize">
            {STATUS_CONFIG[row.status]?.label || row.status}
          </span>
        ),
    },
  ];

  const approvalColumns = [
    {
      key: 'reference',
      label: 'Item',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900">
            {row.reference} · {row.title}
          </div>
          <div className="text-xs text-slate-500">
            {row.kind} · {row.costCode} · Requested by {row.requester}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: 'Commitment',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.amount)}</span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.pending;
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
        row.status === 'pending' ? (
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                openConfirmation(row, 'reject', `Reject ${row.reference}`, row.amount)
              }
            >
              Reject
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                openConfirmation(row, 'approve', `Approve ${row.reference}`, row.amount)
              }
            >
              Approve
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-500 capitalize">{row.status}</span>
        ),
    },
  ];

  const receiptColumns = [
    {
      key: 'grn',
      label: 'GRN Docket',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.grnNumber}</div>
          <div className="text-xs text-slate-500">PO: {row.poReference}</div>
        </div>
      ),
    },
    {
      key: 'material',
      label: 'Material & Supplier',
      render: (row) => (
        <div>
          <div className="font-medium text-slate-900">{row.material}</div>
          <div className="text-xs text-slate-500">{row.supplier}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      label: 'Received Qty',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.receivedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'receivedAt',
      label: 'Logged',
      render: (row) => (
        <span className="text-xs text-slate-500 tabular-nums">
          {row.receivedAt} ({row.receivedBy})
        </span>
      ),
    },
  ];

  const invoiceColumns = [
    {
      key: 'invoice',
      label: 'Invoice',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.invoiceNumber}</div>
          <div className="text-xs text-slate-500">
            {row.poReference} · {row.supplier}
          </div>
        </div>
      ),
    },
    {
      key: 'billed',
      label: 'Billed Amount',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.billedAmount)}
        </span>
      ),
    },
    {
      key: 'variance',
      label: 'Variance vs PO',
      align: 'right',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.varianceAmount > 0 ? 'text-rose-600' : 'text-emerald-700'
          }`}
        >
          {formatMoney(row.varianceAmount)}
        </span>
      ),
    },
    {
      key: 'matchStatus',
      label: '3-Way Match',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.matchStatus] || STATUS_CONFIG.matched;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'resolve',
      label: '',
      align: 'right',
      render: (row) =>
        row.matchStatus !== 'matched' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              openConfirmation(
                row,
                'resolve_match',
                `Resolve 3-way match for ${row.invoiceNumber}`,
                row.billedAmount
              )
            }
          >
            Resolve match
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Cleared
          </span>
        ),
    },
  ];

  const activeConfig = (() => {
    if (activeTab === 'orders') return { columns: orderColumns, rows: orders };
    if (activeTab === 'approvals') return { columns: approvalColumns, rows: approvals };
    if (activeTab === 'receipts') return { columns: receiptColumns, rows: receipts };
    if (activeTab === 'invoices') return { columns: invoiceColumns, rows: invoices };
    return { columns: requestColumns, rows: requests };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_PROCUREMENT_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Procurement</h1>
          <p className="mt-1 text-sm text-slate-500">
            Move requests through approval, purchasing, receipt, and invoice matching.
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
            className="mt-4 sm:mt-0 min-h-[48px] sm:min-h-[40px]"
            onClick={() => {
              setFormError('');
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create request
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Source-to-Pay Pipeline
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.openCommitments)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Awaiting Approval
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.awaitingCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Part Received POs
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.partReceivedCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            3-Way Match Variance
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {formatMoney(kpis.varianceExposure)}
          </div>
        </div>
      </div>

      {/* Main Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {PROCUREMENT_TABS.map((tab) => {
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
                {tab.key === 'requests' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.requestsTotal ?? requests.length}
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
              placeholder="Search source to pay..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search source to pay"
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
              aria-label="Export procurement CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Workflow status:</span>
            {[
              { key: 'all', label: 'All' },
              { key: 'awaiting_approval', label: 'Awaiting approval' },
              { key: 'part_received', label: 'Part received' },
              { key: 'approved', label: 'Approved' },
              { key: 'draft', label: 'Draft' },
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
          columns={activeConfig.columns}
          data={effectiveRows}
          isLoading={effectiveLoading}
          error={effectiveError}
          onRetry={() => {
            setPreviewState('list');
            refetch();
          }}
          emptyTitle="No procurement records match your filters"
          emptyDescription="Adjust your search query or create a new purchase request to initiate sourcing."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset procurement view
            </Button>
          }
          renderMobileCard={(row) => {
            const label = row.reference || row.grnNumber || row.invoiceNumber;
            const amount = row.value ?? row.amount ?? row.billedAmount;
            const cfg = STATUS_CONFIG[row.status || row.matchStatus] || STATUS_CONFIG.draft;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 tabular-nums">{label}</div>
                    <div className="text-xs text-slate-500">
                      {row.subject || row.supplier || row.title || row.material}
                    </div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {cfg.label}
                  </Badge>
                </div>

                {amount !== undefined && (
                  <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs">
                    <span className="text-slate-500">Financial Value</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatMoney(amount)}
                    </span>
                  </div>
                )}

                {activeTab === 'approvals' && row.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      className="flex-1 min-h-[48px]"
                      onClick={() =>
                        openConfirmation(row, 'reject', `Reject ${row.reference}`, row.amount)
                      }
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      className="flex-1 min-h-[48px]"
                      onClick={() =>
                        openConfirmation(row, 'approve', `Approve ${row.reference}`, row.amount)
                      }
                    >
                      Approve
                    </Button>
                  </div>
                )}

                {activeTab === 'requests' && ['awaiting_approval', 'draft'].includes(row.status) && (
                  <Button
                    variant="secondary"
                    className="w-full min-h-[48px]"
                    onClick={() =>
                      openConfirmation(row, 'approve', `Approve ${row.reference}`, row.value)
                    }
                  >
                    Review &amp; Confirm Approval
                  </Button>
                )}
              </div>
            );
          }}
        />
      </div>

      {/* Create Purchase Request Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create purchase request"
        subtitle="Submit a material or subcontract package for BOQ-linked approval."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-pr-form"
              variant="primary"
              loading={createRequest.isPending}
            >
              Confirm &amp; submit request
            </Button>
          </>
        }
      >
        <form id="create-pr-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Package / Supplier description"
            required
            placeholder="e.g. Post-tensioned slab tendons - Level 4"
            value={newRequest.subject}
            onChange={(e) => setNewRequest((p) => ({ ...p, subject: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Cost code"
              required
              value={newRequest.costCode}
              onChange={(e) => setNewRequest((p) => ({ ...p, costCode: e.target.value }))}
            />
            <Input
              label="Needed by"
              value={newRequest.neededBy}
              onChange={(e) => setNewRequest((p) => ({ ...p, neededBy: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Quantity"
              type="number"
              step="0.001"
              min="0"
              required
              placeholder="24.000"
              inputClassName="tabular-nums"
              value={newRequest.quantity}
              onChange={(e) => setNewRequest((p) => ({ ...p, quantity: e.target.value }))}
            />
            <Input
              label="Unit"
              value={newRequest.unit}
              onChange={(e) => setNewRequest((p) => ({ ...p, unit: e.target.value }))}
            />
            <Input
              label="Estimated value (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="48500.00"
              inputClassName="tabular-nums"
              value={newRequest.value}
              onChange={(e) => setNewRequest((p) => ({ ...p, value: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Human-Confirmed Financial Action Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.title || 'Confirm financial action'}
        subtitle="Human confirmation is required before committing or matching procurement funds."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmTarget?.actionType === 'reject' ? 'danger' : 'primary'}
              loading={confirmAction.isPending}
              onClick={handleConfirmSubmit}
            >
              Confirm action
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
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {confirmTarget.row.reference || confirmTarget.row.invoiceNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Financial Amount</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatMoney(confirmTarget.amount || 0)}
                </span>
              </div>
            </div>

            <Input
              label="Approval / Match audit note"
              placeholder="Enter commercial sign-off or variance note..."
              value={confirmNotes}
              onChange={(e) => setConfirmNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
