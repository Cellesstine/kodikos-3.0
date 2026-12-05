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
  useAddEquipmentMutation,
  useConfirmEquipmentActionMutation,
  useEquipmentQuery,
} from './equipmentApi';

const EQUIPMENT_TABS = [
  { key: 'register', label: 'Register' },
  { key: 'rentals', label: 'Rentals' },
  { key: 'usage_log', label: 'Usage log' },
  { key: 'utilization', label: 'Utilization' },
  { key: 'proposals', label: 'Proposals' },
];

const STATUS_BADGE = {
  in_use: { tone: 'success', label: 'In use' },
  idle: { tone: 'warning', label: 'Idle' },
  maintenance: { tone: 'danger', label: 'Maintenance' },
  returned: { tone: 'neutral', label: 'Returned' },
  pending: { tone: 'warning', label: 'Pending' },
  approved: { tone: 'success', label: 'Approved' },
  rejected: { tone: 'danger', label: 'Rejected' },
};

const SAMPLE_EQUIPMENT_ERROR = {
  error: {
    code: 'FLEET_TELEMATICS_ERROR',
    message: 'Unable to retrieve heavy plant GPS and utilization register.',
    fields: {
      telematics: 'Site asset gateway heartbeat failed after 3 retries.',
    },
  },
};

export default function EquipmentPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'register';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newAsset, setNewAsset] = useState({
    name: '',
    site: 'Pôle Urbain Sidi Abdellah',
    ownership: 'Rented',
    dailyCost: '',
  });
  const [formError, setFormError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [usageHours, setUsageHours] = useState('8.000');
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useEquipmentQuery({
    projectId,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const addEquipment = useAddEquipmentMutation();
  const confirmAction = useConfirmEquipmentActionMutation();

  const items = data?.items || [];
  const proposals = data?.proposals || [];
  const usageLog = data?.usageLog || [];

  const kpis = useMemo(() => {
    const assetCount = items.length;
    const avgUtil =
      items.length > 0
        ? Math.round(items.reduce((sum, e) => sum + Number(e.utilization || 0), 0) / items.length)
        : 0;
    const dailyBurn = items.reduce((sum, e) => sum + Number(e.dailyCost || 0), 0);
    const idleBurn = items
      .filter((e) => e.status === 'idle')
      .reduce((sum, e) => sum + Number(e.dailyCost || 0), 0);
    return { assetCount, avgUtil, dailyBurn, idleBurn };
  }, [items]);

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

  async function handleAddSubmit(e) {
    e.preventDefault();
    setFormError('');
    const cost = Number(newAsset.dailyCost);
    if (!newAsset.name.trim()) {
      setFormError('Equipment name & unit code are required.');
      return;
    }
    if (!Number.isFinite(cost) || cost < 0) {
      setFormError('Daily cost must be a valid numeric(14,2) rate.');
      return;
    }
    try {
      await addEquipment.mutateAsync({
        projectId,
        name: newAsset.name.trim(),
        site: newAsset.site.trim() || 'Pôle Urbain Sidi Abdellah',
        ownership: newAsset.ownership,
        dailyCost: Number(cost.toFixed(2)),
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to add equipment.');
      return;
    }
    setAddOpen(false);
    setNewAsset({
      name: '',
      site: 'Pôle Urbain Sidi Abdellah',
      ownership: 'Rented',
      dailyCost: '',
    });
  }

  async function handleConfirmAction() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmAction.mutateAsync({
        targetId: confirmTarget.row.id,
        action: confirmTarget.action,
        hours: Number(usageHours || 0),
        notes: confirmNotes,
      });
      setConfirmTarget(null);
      setConfirmNotes('');
    } catch (err) {
      setConfirmError(err?.message || 'Unable to complete equipment action.');
    }
  }

  function handleExportCsv() {
    const headers = ['Equipment', 'Site', 'Status', 'Utilization %', 'Daily Cost'];
    const rows = items.map((e) => [
      e.name,
      e.site,
      e.statusLabel,
      `${e.utilization}%`,
      formatMoney(e.dailyCost),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'constructly-equipment.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const registerColumns = [
    {
      key: 'equipment',
      label: 'Equipment',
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
      key: 'site',
      label: 'Site',
      render: (row) => (
        <Badge tone="neutral" dot>
          {row.site}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.in_use;
        return (
          <Badge tone={cfg.tone} dot>
            {row.statusLabel || cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'utilization',
      label: 'Utilization',
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${
                row.utilization < 50 ? 'bg-emerald-500' : 'bg-slate-900'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, row.utilization))}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-slate-700 tabular-nums">
            {row.utilization}%
          </span>
        </div>
      ),
    },
    {
      key: 'dailyCost',
      label: 'Daily cost',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.dailyCost)}
        </span>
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
              label: 'Log shift hours',
              onClick: () => {
                setConfirmError('');
                setConfirmTarget({
                  row,
                  action: 'log_usage',
                  title: `Log shift usage for ${row.name}`,
                });
              },
            },
            {
              label: 'Off-hire / Return plant',
              tone: 'danger',
              hidden: row.ownership !== 'Rented' || row.status === 'returned',
              onClick: () => {
                setConfirmError('');
                setConfirmTarget({
                  row,
                  action: 'off_hire',
                  title: `Confirm off-hire / return for ${row.name}`,
                });
              },
            },
          ]}
        />
      ),
    },
  ];

  const usageColumns = [
    {
      key: 'assetName',
      label: 'Equipment',
      render: (row) => <span className="font-semibold text-slate-900">{row.assetName}</span>,
    },
    {
      key: 'site',
      label: 'Site',
      render: (row) => <span className="text-slate-600">{row.site}</span>,
    },
    {
      key: 'operator',
      label: 'Operator',
      render: (row) => <span className="text-slate-600">{row.operator}</span>,
    },
    {
      key: 'hours',
      label: 'Logged Hours',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.hours, 'hrs')}
        </span>
      ),
    },
    {
      key: 'shiftDate',
      label: 'Shift Date',
      render: (row) => <span className="text-xs text-slate-500 tabular-nums">{row.shiftDate}</span>,
    },
  ];

  const proposalColumns = [
    {
      key: 'assetName',
      label: 'Proposal',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900">
            {row.reference} · {row.assetName}
          </div>
          <div className="text-xs text-slate-500">
            {row.site} · {row.vendor} · {row.reason}
          </div>
        </div>
      ),
    },
    {
      key: 'totalCost',
      label: 'Financial Impact',
      align: 'right',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.totalCost < 0 ? 'text-emerald-700' : 'text-slate-900'
          }`}
        >
          {formatMoney(row.totalCost)}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.pending;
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
                setConfirmTarget({
                  row,
                  action: 'reject_proposal',
                  title: `Reject ${row.reference}`,
                })
              }
            >
              Reject
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                setConfirmTarget({
                  row,
                  action: 'approve_proposal',
                  title: `Approve ${row.reference}`,
                })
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

  const activeConfig = (() => {
    if (activeTab === 'rentals') {
      return { columns: registerColumns, rows: items.filter((e) => e.ownership === 'Rented') };
    }
    if (activeTab === 'usage_log') {
      return { columns: usageColumns, rows: usageLog };
    }
    if (activeTab === 'utilization') {
      return {
        columns: registerColumns,
        rows: [...items].sort((a, b) => a.utilization - b.utilization),
      };
    }
    if (activeTab === 'proposals') {
      return { columns: proposalColumns, rows: proposals };
    }
    return { columns: registerColumns, rows: items };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_EQUIPMENT_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Equipment</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage owned and rented equipment, utilization, assignments, and returns.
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
            Add equipment
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Registered Fleet Assets
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.assetCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Average Utilization
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.avgUtil}%
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Daily Fleet Run Rate
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.dailyBurn)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Idle Plant Cost / Day
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {formatMoney(kpis.idleBurn)}
          </div>
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {EQUIPMENT_TABS.map((tab) => {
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
                {tab.key === 'register' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.total ?? items.length}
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
              placeholder="Search plant & assets..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search plant and assets"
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
              aria-label="Export equipment CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Asset status:</span>
            {[
              { key: 'all', label: 'All' },
              { key: 'in_use', label: 'In use' },
              { key: 'idle', label: 'Idle' },
              { key: 'maintenance', label: 'Maintenance' },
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
          emptyTitle="No equipment records match your filters"
          emptyDescription="Reset filters or register a new owned or hired plant asset."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset fleet register
            </Button>
          }
          renderMobileCard={(row) => {
            if (activeTab === 'proposals') {
              const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.pending;
              return (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {row.reference} · {row.assetName}
                      </div>
                      <div className="text-xs text-slate-500">{row.reason}</div>
                    </div>
                    <Badge tone={cfg.tone} dot>
                      {cfg.label}
                    </Badge>
                  </div>
                  <div className="flex justify-between rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs">
                    <span className="text-slate-500">Financial impact</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatMoney(row.totalCost)}
                    </span>
                  </div>
                  {row.status === 'pending' && (
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        className="flex-1 min-h-[48px]"
                        onClick={() =>
                          setConfirmTarget({
                            row,
                            action: 'reject_proposal',
                            title: `Reject ${row.reference}`,
                          })
                        }
                      >
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        className="flex-1 min-h-[48px]"
                        onClick={() =>
                          setConfirmTarget({
                            row,
                            action: 'approve_proposal',
                            title: `Approve ${row.reference}`,
                          })
                        }
                      >
                        Approve
                      </Button>
                    </div>
                  )}
                </div>
              );
            }

            if (activeTab === 'usage_log') {
              return (
                <div className="space-y-2">
                  <div className="flex justify-between text-sm font-semibold text-slate-900">
                    <span>{row.assetName}</span>
                    <span className="tabular-nums">{formatQuantity(row.hours, 'hrs')}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {row.site} · {row.operator} · {row.shiftDate}
                  </div>
                </div>
              );
            }

            const cfg = STATUS_BADGE[row.status] || STATUS_BADGE.in_use;
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
                      {row.code}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.name}</div>
                      <div className="text-xs text-slate-500">{row.site}</div>
                    </div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {row.statusLabel || cfg.label}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs">
                  <span className="text-slate-500">Utilization: {row.utilization}%</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatMoney(row.dailyCost)}/day
                  </span>
                </div>
              </div>
            );
          }}
        />
      </div>

      {/* Add Equipment Modal */}
      <Modal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add equipment asset"
        subtitle="Register owned plant or new hired equipment on site."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-equipment-form"
              variant="primary"
              loading={addEquipment.isPending}
            >
              Confirm &amp; add asset
            </Button>
          </>
        }
      >
        <form id="add-equipment-form" onSubmit={handleAddSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Asset name & code"
            required
            placeholder="e.g. Scissor Lift SL-09"
            value={newAsset.name}
            onChange={(e) => setNewAsset((a) => ({ ...a, name: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Assigned site"
              value={newAsset.site}
              onChange={(e) => setNewAsset((a) => ({ ...a, site: e.target.value }))}
            />
            <Input
              label="Daily cost (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="340.00"
              inputClassName="tabular-nums"
              value={newAsset.dailyCost}
              onChange={(e) => setNewAsset((a) => ({ ...a, dailyCost: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Human-Confirmed Equipment Action Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.title || 'Confirm fleet action'}
        subtitle="Confirm operational or financial change for site plant ledger."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmTarget?.action === 'off_hire' || confirmTarget?.action === 'reject_proposal' ? 'danger' : 'primary'}
              loading={confirmAction.isPending}
              onClick={handleConfirmAction}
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
            {confirmTarget.action === 'log_usage' && (
              <Input
                label="Shift hours logged"
                type="number"
                step="0.001"
                inputClassName="tabular-nums"
                value={usageHours}
                onChange={(e) => setUsageHours(e.target.value)}
              />
            )}
            <Input
              label="Fleet coordinator notes"
              placeholder="Document operator sign-off or off-hire docket..."
              value={confirmNotes}
              onChange={(e) => setConfirmNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
