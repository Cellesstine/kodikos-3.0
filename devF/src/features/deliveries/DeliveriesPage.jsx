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
  useConfirmDeliveryMutation,
  useDeliveriesQuery,
  useScheduleDeliveryMutation,
} from './deliveriesApi';

const DELIVERY_TABS = [
  { key: 'all_deliveries', label: 'Scheduled' },
  { key: 'gate_checkins', label: 'Gate check-ins' },
  { key: 'bl_verification', label: 'BL verification' },
  { key: 'discrepancies', label: 'Discrepancies' },
];

const DELIVERY_STATUS = {
  scheduled: { tone: 'neutral', label: 'Planifié' },
  in_transit: { tone: 'warning', label: 'En transit' },
  verified: { tone: 'success', label: 'BL Vérifié' },
  discrepancy: { tone: 'danger', label: 'Écart quantité' },
};

const SAMPLE_DELIVERY_ERROR = {
  error: {
    code: 'GATE_LOGISTICS_OFFLINE',
    message: 'Unable to synchronize site gate Bon de Livraison logs.',
    fields: {
      weighbridge_id: 'Portail B weighbridge sensor returned HTTP 503.',
    },
  },
};

export default function DeliveriesPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'all_deliveries';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [newDelivery, setNewDelivery] = useState({
    poReference: 'BC-2390',
    supplier: 'Tosyali Algérie',
    material: '',
    orderedQty: '',
    unit: 't',
    valueDzd: '',
    vehiclePlate: '00412-126-16 (Alger)',
  });
  const [formError, setFormError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [deliveredQty, setDeliveredQty] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useDeliveriesQuery({
    projectId,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const scheduleDelivery = useScheduleDeliveryMutation();
  const confirmDelivery = useConfirmDeliveryMutation();

  const deliveries = data?.items || [];

  const kpis = useMemo(() => {
    const totalCount = deliveries.length;
    const totalValue = deliveries.reduce((sum, d) => sum + Number(d.valueDzd || 0), 0);
    const verifiedCount = deliveries.filter((d) => d.status === 'verified').length;
    const discrepancyCount = deliveries.filter((d) => d.status === 'discrepancy').length;
    return { totalCount, totalValue, verifiedCount, discrepancyCount };
  }, [deliveries]);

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

  async function handleScheduleSubmit(e) {
    e.preventDefault();
    setFormError('');
    const qty = Number(newDelivery.orderedQty);
    const val = Number(newDelivery.valueDzd);
    if (!newDelivery.material.trim()) {
      setFormError('Material description is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormError('Quantity must be a positive numeric(14,3) value.');
      return;
    }
    if (!Number.isFinite(val) || val < 0) {
      setFormError('Value in DZD must be a valid numeric(14,2) amount.');
      return;
    }
    try {
      await scheduleDelivery.mutateAsync({
        projectId,
        ...newDelivery,
        orderedQty: Number(qty.toFixed(3)),
        valueDzd: Number(val.toFixed(2)),
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to schedule delivery.');
      return;
    }
    setScheduleOpen(false);
    setNewDelivery({
      poReference: 'BC-2390',
      supplier: 'Tosyali Algérie',
      material: '',
      orderedQty: '',
      unit: 't',
      valueDzd: '',
      vehiclePlate: '00412-126-16 (Alger)',
    });
  }

  function openConfirmModal(row, action) {
    setConfirmTarget({ row, action });
    const defaultQty =
      row.status === 'discrepancy' && row.remainingQty > 0
        ? row.remainingQty
        : row.orderedQty ?? row.deliveredQty ?? '';
    setDeliveredQty(String(defaultQty));
    setConfirmNotes('');
    setConfirmError('');
  }

  async function handleConfirmSubmit() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmDelivery.mutateAsync({
        deliveryId: confirmTarget.row.id,
        action: confirmTarget.action,
        deliveredQty: Number(deliveredQty || confirmTarget.row.orderedQty),
        notes: confirmNotes,
      });
      setConfirmTarget(null);
    } catch (err) {
      setConfirmError(err?.message || 'Unable to confirm delivery BL.');
    }
  }

  function handleExportCsv() {
    const headers = ['BL Number', 'PO Reference', 'Supplier', 'Material', 'Delivered Qty', 'Value (DZD)', 'Status'];
    const rows = deliveries.map((d) => [
      d.blNumber,
      d.poReference,
      d.supplier,
      d.material,
      formatQuantity(d.deliveredQty, d.unit),
      formatMoney(d.valueDzd),
      DELIVERY_STATUS[d.status]?.label || d.status,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deliveries-bl-${projectId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = [
    {
      key: 'bl',
      label: 'Bon de Livraison',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.blNumber}</div>
          <div className="text-xs text-slate-500">
            {row.poReference} · {row.vehiclePlate}
          </div>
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
      label: 'Delivered / Ordered',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-slate-800 tabular-nums">
          {formatQuantity(row.deliveredQty, row.unit)} / {formatQuantity(row.orderedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'valueDzd',
      label: 'Value (DZD)',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.valueDzd)}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = DELIVERY_STATUS[row.status] || DELIVERY_STATUS.scheduled;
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
        row.status === 'verified' ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Accepté
          </span>
        ) : (
          <ActionMenu
            ariaLabel={`Actions for ${row.blNumber}`}
            items={[
              {
                label: 'Verify BL & Accept',
                tone: 'success',
                onClick: () => openConfirmModal(row, 'verify_bl'),
              },
              {
                label: 'Flag quantity variance',
                tone: 'danger',
                onClick: () => openConfirmModal(row, 'flag_discrepancy'),
              },
            ]}
          />
        ),
    },
  ];

  const tabRows = useMemo(() => {
    if (activeTab === 'gate_checkins') {
      return deliveries.filter((d) => d.status === 'in_transit' || d.status === 'scheduled');
    }
    if (activeTab === 'bl_verification') {
      return deliveries.filter((d) => d.status !== 'verified');
    }
    if (activeTab === 'discrepancies') {
      return deliveries.filter((d) => d.status === 'discrepancy');
    }
    return deliveries;
  }, [deliveries, activeTab]);

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_DELIVERY_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : tabRows;

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            Deliveries &amp; Gate Logistics (BL)
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Schedule site arrivals, check weighbridge quantities, and certify Bons de Livraison.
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
              setScheduleOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Schedule delivery
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Active Deliveries
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.totalCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Delivery Value
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.totalValue)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            BL Verified
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.verifiedCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Quantity Discrepancies
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {kpis.discrepancyCount}
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {DELIVERY_TABS.map((tab) => {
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
                {tab.key === 'all_deliveries' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.total ?? deliveries.length}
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
              placeholder="Search BL, BC, supplier..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search deliveries"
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
              aria-label="Export deliveries CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-6 py-3">
            <span className="text-xs font-medium text-slate-500">BL Status:</span>
            {[
              { key: 'all', label: 'All' },
              { key: 'scheduled', label: 'Planifié' },
              { key: 'in_transit', label: 'En transit' },
              { key: 'discrepancy', label: 'Écart quantité' },
              { key: 'verified', label: 'BL Vérifié' },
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
          columns={columns}
          data={effectiveRows}
          isLoading={effectiveLoading}
          error={effectiveError}
          onRetry={() => {
            setPreviewState('list');
            refetch();
          }}
          emptyTitle="No deliveries match your filters"
          emptyDescription="Reset filters or schedule a new Bon de Livraison arrival."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset deliveries view
            </Button>
          }
          renderMobileCard={(row) => {
            const cfg = DELIVERY_STATUS[row.status] || DELIVERY_STATUS.scheduled;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 tabular-nums">
                      {row.blNumber} · {row.material}
                    </div>
                    <div className="text-xs text-slate-500">
                      {row.supplier} · {row.gateWindow}
                    </div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {cfg.label}
                  </Badge>
                </div>
                <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
                  <span className="text-slate-600 tabular-nums">
                    {formatQuantity(row.deliveredQty, row.unit)}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatMoney(row.valueDzd)}
                  </span>
                </div>
                {row.status !== 'verified' && (
                  <Button
                    variant="secondary"
                    className="w-full min-h-[48px]"
                    onClick={() => openConfirmModal(row, 'verify_bl')}
                  >
                    Verify BL &amp; Accept Delivery
                  </Button>
                )}
              </div>
            );
          }}
        />
      </div>

      {/* Schedule Delivery Modal */}
      <Modal
        isOpen={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title="Schedule site delivery (BL)"
        subtitle="Register an expected supplier truck arrival against a purchase order."
        footer={
          <>
            <Button variant="secondary" onClick={() => setScheduleOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="schedule-delivery-form"
              variant="primary"
              loading={scheduleDelivery.isPending}
            >
              Confirm schedule
            </Button>
          </>
        }
      >
        <form id="schedule-delivery-form" onSubmit={handleScheduleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Material description"
            required
            placeholder="e.g. Fer à béton HA16 Tosyali"
            value={newDelivery.material}
            onChange={(e) => setNewDelivery((d) => ({ ...d, material: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Supplier"
              value={newDelivery.supplier}
              onChange={(e) => setNewDelivery((d) => ({ ...d, supplier: e.target.value }))}
            />
            <Input
              label="BC / PO Reference"
              value={newDelivery.poReference}
              onChange={(e) => setNewDelivery((d) => ({ ...d, poReference: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Ordered Qty"
              type="number"
              step="0.001"
              required
              inputClassName="tabular-nums"
              value={newDelivery.orderedQty}
              onChange={(e) => setNewDelivery((d) => ({ ...d, orderedQty: e.target.value }))}
            />
            <Input
              label="Unit"
              value={newDelivery.unit}
              onChange={(e) => setNewDelivery((d) => ({ ...d, unit: e.target.value }))}
            />
            <Input
              label="Value (DZD)"
              type="number"
              step="0.01"
              required
              inputClassName="tabular-nums"
              value={newDelivery.valueDzd}
              onChange={(e) => setNewDelivery((d) => ({ ...d, valueDzd: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Human-Confirmed BL Verification Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={
          confirmTarget?.action === 'flag_discrepancy'
            ? `Flag BL discrepancy · ${confirmTarget?.row?.blNumber}`
            : `Verify BL & accept · ${confirmTarget?.row?.blNumber}`
        }
        subtitle="Human confirmation updates site stock and 3-way invoice match readiness."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmTarget?.action === 'flag_discrepancy' ? 'danger' : 'primary'}
              loading={confirmDelivery.isPending}
              onClick={handleConfirmSubmit}
            >
              Confirm BL decision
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
                <span className="text-slate-500">Ordered Qty</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatQuantity(confirmTarget.row.orderedQty, confirmTarget.row.unit)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Financial Value</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatMoney(confirmTarget.row.valueDzd)}
                </span>
              </div>
            </div>

            <Input
              label={`Actual weighed / counted quantity (${confirmTarget.row.unit})`}
              type="number"
              step="0.001"
              inputClassName="tabular-nums"
              value={deliveredQty}
              onChange={(e) => setDeliveredQty(e.target.value)}
            />
            <Input
              label="Gate controller notes"
              placeholder="Bon de Livraison sign-off or shortfall remark..."
              value={confirmNotes}
              onChange={(e) => setConfirmNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
