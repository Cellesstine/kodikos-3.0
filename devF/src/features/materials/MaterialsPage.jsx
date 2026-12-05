import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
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
  useMaterialsQuery,
  useRecordMovementMutation,
  useReorderMaterialMutation,
} from './materialsApi';

const MATERIALS_TABS = [
  { key: 'stock', label: 'Stock by site' },
  { key: 'movements', label: 'Movements' },
  { key: 'materials', label: 'Materials' },
  { key: 'forecast', label: 'Forecast' },
];

const FORECAST_BADGE = {
  shortage_risk: { tone: 'danger' },
  order_soon: { tone: 'warning' },
  healthy: { tone: 'success' },
};

const MOVEMENT_BADGE = {
  receipt: { tone: 'success', label: 'Receipt' },
  issue: { tone: 'amber', label: 'Site issue' },
  transfer: { tone: 'blue', label: 'Transfer' },
};

const SAMPLE_MATERIALS_ERROR = {
  error: {
    code: 'INVENTORY_SYNC_FAILED',
    message: 'Unable to retrieve site warehouse balances from stock ledger.',
    fields: {
      warehouse_id: 'Site yard telemetry scanner is offline.',
    },
  },
};

export default function MaterialsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'stock';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  // Record movement modal
  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementForm, setMovementForm] = useState({
    materialId: '',
    type: 'receipt',
    quantity: '',
    zone: 'Zone C · Site Store',
  });
  const [formError, setFormError] = useState('');

  // Human-confirmed reorder PR modal
  const [reorderTarget, setReorderTarget] = useState(null);
  const [reorderQty, setReorderQty] = useState('');
  const [reorderNotes, setReorderNotes] = useState('');
  const [reorderError, setReorderError] = useState('');

  const { data, isLoading, error, refetch } = useMaterialsQuery({
    projectId,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const recordMovement = useRecordMovementMutation();
  const reorderMaterial = useReorderMaterialMutation();

  const stockItems = data?.stock || [];
  const catalogItems = data?.catalog || stockItems;
  const movements = data?.movements || [];

  const kpis = useMemo(() => {
    const skuCount = stockItems.length;
    const atRiskCount = stockItems.filter((i) => i.forecastStatus !== 'healthy').length;
    const stockValuation = stockItems.reduce(
      (sum, i) => sum + Number(i.onHand || 0) * Number(i.unitCost || 0),
      0
    );
    const totalAvailableUnits = stockItems.filter((i) => i.forecastStatus === 'shortage_risk').length;
    return { skuCount, atRiskCount, stockValuation, totalAvailableUnits };
  }, [stockItems]);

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

  async function handleRecordMovement(e) {
    e.preventDefault();
    setFormError('');
    const qty = Number(movementForm.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormError('Quantity must be a positive numeric(14,3) value.');
      return;
    }
    try {
      await recordMovement.mutateAsync({
        projectId,
        materialId: movementForm.materialId,
        type: movementForm.type,
        quantity: Number(qty.toFixed(3)),
        zone: movementForm.zone.trim() || 'Main Site Store',
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to record stock movement.');
      return;
    }
    setMovementModalOpen(false);
    setMovementForm({
      materialId: stockItems[0]?.id || '',
      type: 'receipt',
      quantity: '',
      zone: 'Zone C · Site Store',
    });
  }

  function openReorderModal(row) {
    setReorderTarget(row);
    setReorderQty(String(row.reorderQty || '0.000'));
    setReorderNotes('');
    setReorderError('');
  }

  async function handleConfirmReorder() {
    if (!reorderTarget) return;
    setReorderError('');
    try {
      await reorderMaterial.mutateAsync({
        projectId,
        materialId: reorderTarget.id,
        quantity: Number(reorderQty || reorderTarget.reorderQty || 0),
        notes: reorderNotes,
      });
      setReorderTarget(null);
    } catch (err) {
      setReorderError(err?.message || 'Unable to create reorder purchase request.');
    }
  }

  function handleExportCsv() {
    const headers = ['Material', 'On Hand', 'Allocated', 'Available', 'Unit', 'Forecast Status'];
    const rows = stockItems.map((m) => [
      m.name,
      formatQuantity(m.onHand),
      formatQuantity(m.allocated),
      formatQuantity(m.available),
      m.unit,
      m.forecastLabel,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `materials-stock-${projectId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const stockColumns = [
    {
      key: 'material',
      label: 'Material',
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
      key: 'onHand',
      label: 'On hand',
      render: (row) => (
        <Badge tone="neutral" dot className="tabular-nums font-semibold">
          {formatQuantity(row.onHand, row.unit)}
        </Badge>
      ),
    },
    {
      key: 'allocated',
      label: 'Allocated',
      render: (row) => (
        <span className="text-slate-700 tabular-nums">{formatQuantity(row.allocated, row.unit)}</span>
      ),
    },
    {
      key: 'available',
      label: 'Available',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.available, row.unit)}
        </span>
      ),
    },
    {
      key: 'forecast',
      label: 'Forecast status',
      render: (row) => {
        const badge = FORECAST_BADGE[row.forecastStatus] || FORECAST_BADGE.healthy;
        return (
          <Badge tone={badge.tone} dot>
            {row.forecastLabel}
          </Badge>
        );
      },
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
              label: 'Record movement',
              onClick: () => {
                setFormError('');
                setMovementForm((f) => ({ ...f, materialId: row.id }));
                setMovementModalOpen(true);
              },
            },
            {
              label: 'Draft reorder PR',
              tone: 'success',
              onClick: () => openReorderModal(row),
            },
          ]}
        />
      ),
    },
  ];

  const movementColumns = [
    {
      key: 'reference',
      label: 'Movement',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.reference}</div>
          <div className="text-xs text-slate-500">{row.zone}</div>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Type',
      render: (row) => {
        const cfg = MOVEMENT_BADGE[row.type] || MOVEMENT_BADGE.issue;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'materialName',
      label: 'Material',
      render: (row) => <span className="font-medium text-slate-900">{row.materialName}</span>,
    },
    {
      key: 'quantity',
      label: 'Quantity',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.quantity, row.unit)}
        </span>
      ),
    },
    {
      key: 'timestamp',
      label: 'Logged',
      render: (row) => (
        <span className="text-xs text-slate-500 tabular-nums">
          {row.timestamp} · {row.recordedBy}
        </span>
      ),
    },
  ];

  const catalogColumns = [
    ...stockColumns.slice(0, 1),
    {
      key: 'category',
      label: 'Category',
      render: (row) => <span className="text-slate-600">{row.category}</span>,
    },
    {
      key: 'unitCost',
      label: 'Standard Rate',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-slate-800 tabular-nums">{formatMoney(row.unitCost)}</span>
      ),
    },
    {
      key: 'valuation',
      label: 'On-Hand Valuation',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(Number(row.onHand) * Number(row.unitCost))}
        </span>
      ),
    },
  ];

  const forecastColumns = [
    ...stockColumns.slice(0, 1),
    {
      key: 'dailyBurn',
      label: 'Burn Rate / Day',
      align: 'right',
      render: (row) => (
        <span className="text-slate-700 tabular-nums">{formatQuantity(row.dailyBurn, row.unit)}</span>
      ),
    },
    {
      key: 'daysCover',
      label: 'Cover',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.daysCover <= 10 ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          {row.daysCover} days
        </span>
      ),
    },
    {
      key: 'reorderQty',
      label: 'Recommended Reorder',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-slate-900 tabular-nums">
          {formatQuantity(row.reorderQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'estCost',
      label: 'Est. Reorder Value',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(Number(row.reorderQty) * Number(row.unitCost))}
        </span>
      ),
    },
    {
      key: 'action',
      label: '',
      align: 'right',
      render: (row) => (
        <Button variant="secondary" size="sm" onClick={() => openReorderModal(row)}>
          Draft PR
        </Button>
      ),
    },
  ];

  const activeConfig = (() => {
    if (activeTab === 'movements') return { columns: movementColumns, rows: movements };
    if (activeTab === 'materials') return { columns: catalogColumns, rows: catalogItems };
    if (activeTab === 'forecast') return { columns: forecastColumns, rows: catalogItems };
    return { columns: stockColumns, rows: stockItems };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_MATERIALS_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            Materials &amp; Stock
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            See what is on hand, where it moved, and what each site will need next.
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
              setMovementForm((f) => ({
                ...f,
                materialId: catalogItems.some((m) => m.id === f.materialId)
                  ? f.materialId
                  : catalogItems[0]?.id || '',
              }));
              setMovementModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Record movement
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Tracked Site SKUs
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.skuCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            On-Hand Stock Valuation
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.stockValuation)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Reorder / Action Items
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.atRiskCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Critical Shortages (&lt;10d)
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {kpis.totalAvailableUnits}
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {MATERIALS_TABS.map((tab) => {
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
                {tab.key === 'stock' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.total ?? stockItems.length}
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
              placeholder="Search site inventory..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search site inventory"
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
              aria-label="Export site stock CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Forecast health:</span>
            {[
              { key: 'all', label: 'All SKUs' },
              { key: 'shortage_risk', label: 'Shortage risk' },
              { key: 'order_soon', label: 'Order soon' },
              { key: 'healthy', label: 'Healthy' },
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
          emptyTitle="No site inventory records found"
          emptyDescription="Adjust your search filter or record a new material receipt to track site stock."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset inventory view
            </Button>
          }
          renderMobileCard={(row) => {
            if (activeTab === 'movements') {
              const cfg = MOVEMENT_BADGE[row.type] || MOVEMENT_BADGE.issue;
              return (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.materialName}</div>
                      <div className="text-xs text-slate-500">
                        {row.reference} · {row.zone}
                      </div>
                    </div>
                    <Badge tone={cfg.tone} dot>
                      {cfg.label}
                    </Badge>
                  </div>
                  <div className="flex justify-between rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs">
                    <span className="text-slate-500">{row.timestamp}</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatQuantity(row.quantity, row.unit)}
                    </span>
                  </div>
                </div>
              );
            }

            const badge = FORECAST_BADGE[row.forecastStatus] || FORECAST_BADGE.healthy;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
                      {row.code}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{row.name}</span>
                  </div>
                  <Badge tone={badge.tone} dot>
                    {row.forecastLabel}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#F8FAFC] p-3 text-xs">
                  <div>
                    <div className="text-slate-400">On hand</div>
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {formatQuantity(row.onHand, row.unit)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Allocated</div>
                    <div className="font-medium text-slate-700 tabular-nums">
                      {formatQuantity(row.allocated, row.unit)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-400">Available</div>
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {formatQuantity(row.available, row.unit)}
                    </div>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  className="w-full min-h-[48px]"
                  onClick={() => openReorderModal(row)}
                >
                  Draft Reorder Purchase Request
                </Button>
              </div>
            );
          }}
        />
      </div>

      {/* Record Movement Modal */}
      <Modal
        isOpen={movementModalOpen}
        onClose={() => setMovementModalOpen(false)}
        title="Record material movement"
        subtitle="Log site delivery receipt, zone allocation issue, or inter-site transfer."
        footer={
          <>
            <Button variant="secondary" onClick={() => setMovementModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="record-movement-form"
              variant="primary"
              loading={recordMovement.isPending}
            >
              Confirm movement
            </Button>
          </>
        }
      >
        <form id="record-movement-form" onSubmit={handleRecordMovement} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">Material SKU</label>
            <select
              value={movementForm.materialId}
              onChange={(e) => setMovementForm((f) => ({ ...f, materialId: e.target.value }))}
              className="h-10 rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {catalogItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">Movement type</label>
              <select
                value={movementForm.type}
                onChange={(e) => setMovementForm((f) => ({ ...f, type: e.target.value }))}
                className="h-10 rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="receipt">Site receipt (+)</option>
                <option value="issue">Zone issue (-)</option>
                <option value="transfer">Inter-site transfer (-)</option>
              </select>
            </div>
            <Input
              label="Quantity"
              type="number"
              step="0.001"
              min="0"
              required
              placeholder="12.500"
              inputClassName="tabular-nums"
              value={movementForm.quantity}
              onChange={(e) => setMovementForm((f) => ({ ...f, quantity: e.target.value }))}
            />
          </div>
          <Input
            label="Zone / Store location"
            value={movementForm.zone}
            onChange={(e) => setMovementForm((f) => ({ ...f, zone: e.target.value }))}
          />
        </form>
      </Modal>

      {/* Human-Confirmed Reorder PR Modal */}
      <Modal
        isOpen={Boolean(reorderTarget)}
        onClose={() => setReorderTarget(null)}
        title="Confirm reorder purchase request"
        subtitle={reorderTarget ? `${reorderTarget.name} · ${reorderTarget.forecastLabel}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReorderTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={reorderMaterial.isPending}
              onClick={handleConfirmReorder}
            >
              Confirm &amp; draft PR
            </Button>
          </>
        }
      >
        {reorderTarget && (
          <div className="space-y-4">
            {reorderError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {reorderError}
              </div>
            )}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Current Available</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatQuantity(reorderTarget.available, reorderTarget.unit)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Estimated Reorder Cost</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatMoney(Number(reorderQty || 0) * Number(reorderTarget.unitCost || 0))}
                </span>
              </div>
            </div>
            <Input
              label={`Reorder quantity (${reorderTarget.unit})`}
              type="number"
              step="0.001"
              inputClassName="tabular-nums"
              value={reorderQty}
              onChange={(e) => setReorderQty(e.target.value)}
            />
            <Input
              label="Buyer justification"
              placeholder="Confirm delivery window or supplier framework..."
              value={reorderNotes}
              onChange={(e) => setReorderNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
