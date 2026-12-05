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
import { formatMoney } from '../../lib/formatters';
import {
  useConfirmSupplierActionMutation,
  useCreateSupplierMutation,
  useSuppliersQuery,
} from './suppliersApi';

const SUPPLIER_TABS = [
  { key: 'directory', label: 'Directory' },
  { key: 'preferred', label: 'Preferred' },
  { key: 'expiring_docs', label: 'Expiring documents' },
  { key: 'reviews', label: 'Reviews' },
];

const STATUS_CONFIG = {
  approved: { tone: 'success', label: 'Approved' },
  review_due: { tone: 'warning', label: 'Review due' },
  expiring_soon: { tone: 'danger', label: 'Expiring soon' },
  verified: { tone: 'success', label: 'Verified' },
};

const SAMPLE_SUPPLIERS_ERROR = {
  error: {
    code: 'VENDOR_COMPLIANCE_UNREACHABLE',
    message: 'Unable to fetch vendor compliance registry and OTIF metrics.',
    fields: {
      supplier_id: 'External insurance verification webhook returned HTTP 504.',
    },
  },
};

export default function SuppliersPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = searchParams.get('tab') || 'directory';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    category: 'Structural steel',
    paymentTerms: 'Net 30',
    preferred: true,
  });
  const [formError, setFormError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useSuppliersQuery({
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const createSupplier = useCreateSupplierMutation();
  const confirmAction = useConfirmSupplierActionMutation();

  const suppliers = data?.items || [];
  const docs = data?.docs || [];

  const kpis = useMemo(() => {
    const approved = suppliers.filter((s) => s.status === 'approved').length;
    const avgOtif =
      suppliers.length > 0
        ? Math.round(suppliers.reduce((sum, s) => sum + Number(s.otif || 0), 0) / suppliers.length)
        : 0;
    const expiringCount = docs.filter((d) => d.status !== 'verified').length;
    const totalCommitment = suppliers.reduce((sum, s) => sum + Number(s.openValue || 0), 0);
    return { approved, avgOtif, expiringCount, totalCommitment };
  }, [suppliers, docs]);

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

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setFormError('');
    if (!newSupplier.name.trim()) {
      setFormError('Supplier legal name is required.');
      return;
    }
    try {
      await createSupplier.mutateAsync({
        name: newSupplier.name.trim(),
        category: newSupplier.category.trim() || 'Materials',
        paymentTerms: newSupplier.paymentTerms,
        preferred: newSupplier.preferred,
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to create supplier.');
      return;
    }
    setAddOpen(false);
    setNewSupplier({
      name: '',
      category: 'Structural steel',
      paymentTerms: 'Net 30',
      preferred: true,
    });
  }

  async function handleConfirmSubmit() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmAction.mutateAsync({
        targetId: confirmTarget.row.id,
        action: confirmTarget.action,
        notes: confirmNotes,
      });
      setConfirmTarget(null);
      setConfirmNotes('');
    } catch (err) {
      setConfirmError(err?.message || 'Unable to update supplier.');
    }
  }

  function handleExportCsv() {
    const headers = ['Supplier', 'Category', 'Status', 'OTIF %', 'Open Orders', 'Open Value'];
    const rows = suppliers.map((s) => [
      s.name,
      s.category,
      STATUS_CONFIG[s.status]?.label || s.status,
      `${s.otif}%`,
      s.openOrders,
      formatMoney(s.openValue),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'constructly-suppliers.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const directoryColumns = [
    {
      key: 'supplier',
      label: 'Supplier',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
            {row.code}
          </span>
          <span className="font-semibold text-slate-900">{row.name}</span>
        </div>
      ),
    },
    {
      key: 'category',
      label: 'Category',
      render: (row) => (
        <Badge tone="neutral" dot>
          {row.category}
        </Badge>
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
      key: 'otif',
      label: 'OTIF',
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-900"
              style={{ width: `${Math.min(100, Math.max(0, row.otif))}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-slate-700 tabular-nums">{row.otif}%</span>
        </div>
      ),
    },
    {
      key: 'openOrders',
      label: 'Open orders',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.openOrders}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{formatMoney(row.openValue)}</div>
        </div>
      ),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <ActionMenu
          ariaLabel={`Actions for ${row.name}`}
          items={[
            {
              label: 'Approve vendor status',
              tone: 'success',
              onClick: () => {
                setConfirmError('');
                setConfirmTarget({
                  row,
                  action: 'approve_supplier',
                  title: `Confirm approval for ${row.name}`,
                });
              },
            },
            {
              label: 'Flag review due',
              onClick: () => {
                setConfirmError('');
                setConfirmTarget({
                  row,
                  action: 'flag_review',
                  title: `Flag compliance review for ${row.name}`,
                });
              },
            },
          ]}
        />
      ),
    },
  ];

  const docColumns = [
    {
      key: 'supplierName',
      label: 'Supplier',
      render: (row) => <span className="font-semibold text-slate-900">{row.supplierName}</span>,
    },
    {
      key: 'docType',
      label: 'Document',
      render: (row) => <span className="text-slate-700">{row.docType}</span>,
    },
    {
      key: 'expiryDate',
      label: 'Expiry',
      render: (row) => (
        <span className="text-xs font-medium text-slate-700 tabular-nums">
          {row.expiryDate} ({row.expiresInDays}d)
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.expiring_soon;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'verify',
      label: '',
      align: 'right',
      render: (row) =>
        row.status !== 'verified' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setConfirmTarget({
                row,
                action: 'verify_doc',
                title: `Verify renewed document for ${row.supplierName}`,
              })
            }
          >
            Verify renewal
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified
          </span>
        ),
    },
  ];

  const activeConfig = (() => {
    if (activeTab === 'preferred') {
      return { columns: directoryColumns, rows: suppliers.filter((s) => s.preferred) };
    }
    if (activeTab === 'expiring_docs') {
      return { columns: docColumns, rows: docs };
    }
    if (activeTab === 'reviews') {
      return { columns: directoryColumns, rows: suppliers.filter((s) => s.status === 'review_due' || s.otif < 93) };
    }
    return { columns: directoryColumns, rows: suppliers };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_SUPPLIERS_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Suppliers</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage supplier compliance, documents, commercial terms, and performance.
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
              setAddOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add supplier
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Approved Vendors
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.approved}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Avg. OTIF Delivery
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.avgOtif}%
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Expiring Compliance Docs
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {kpis.expiringCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Open Supplier Exposure
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.totalCommitment)}
          </div>
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {SUPPLIER_TABS.map((tab) => {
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
                {tab.key === 'directory' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.total ?? suppliers.length}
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
              placeholder="Search supply chain..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search supply chain"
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
              aria-label="Export suppliers CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Compliance status:</span>
            {[
              { key: 'all', label: 'All' },
              { key: 'approved', label: 'Approved' },
              { key: 'review_due', label: 'Review due' },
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
          emptyTitle="No suppliers match your filters"
          emptyDescription="Clear the search filter or onboard a new approved trade supplier."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset supplier directory
            </Button>
          }
          renderMobileCard={(row) => {
            if (activeTab === 'expiring_docs') {
              const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.expiring_soon;
              return (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.supplierName}</div>
                      <div className="text-xs text-slate-500">{row.docType}</div>
                    </div>
                    <Badge tone={cfg.tone} dot>
                      {cfg.label}
                    </Badge>
                  </div>
                  {row.status !== 'verified' && (
                    <Button
                      variant="secondary"
                      className="w-full min-h-[48px]"
                      onClick={() =>
                        setConfirmTarget({
                          row,
                          action: 'verify_doc',
                          title: `Verify renewed document for ${row.supplierName}`,
                        })
                      }
                    >
                      Verify renewal
                    </Button>
                  )}
                </div>
              );
            }

            const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.approved;
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
                      {row.code}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.name}</div>
                      <div className="text-xs text-slate-500">{row.category}</div>
                    </div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {cfg.label}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs">
                  <span className="text-slate-500">OTIF: {row.otif}%</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {row.openOrders} orders · {formatMoney(row.openValue)}
                  </span>
                </div>
              </div>
            );
          }}
        />
      </div>

      {/* Add Supplier Modal */}
      <Modal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        title="Onboard supplier"
        subtitle="Add vendor to the commercial directory and compliance tracker."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-supplier-form"
              variant="primary"
              loading={createSupplier.isPending}
            >
              Confirm &amp; add supplier
            </Button>
          </>
        }
      >
        <form id="add-supplier-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Supplier legal name"
            required
            placeholder="e.g. Metro Precast Structures Ltd"
            value={newSupplier.name}
            onChange={(e) => setNewSupplier((s) => ({ ...s, name: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Trade category"
              value={newSupplier.category}
              onChange={(e) => setNewSupplier((s) => ({ ...s, category: e.target.value }))}
            />
            <Input
              label="Commercial terms"
              value={newSupplier.paymentTerms}
              onChange={(e) => setNewSupplier((s) => ({ ...s, paymentTerms: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Human-Confirmed Compliance Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.title || 'Confirm supplier compliance action'}
        subtitle="Audit confirmation required before updating commercial vendor eligibility."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={confirmAction.isPending}
              onClick={handleConfirmSubmit}
            >
              Confirm update
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {confirmError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {confirmError}
            </div>
          )}
          <Input
            label="Compliance review notes"
            placeholder="Reference certificate ID or commercial audit outcome..."
            value={confirmNotes}
            onChange={(e) => setConfirmNotes(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
