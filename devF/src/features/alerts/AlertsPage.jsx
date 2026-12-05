import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  History,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import ActionMenu from '../../components/ActionMenu';
import AlertCard from '../../components/AlertCard';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import Table from '../../components/Table';
import { formatDateTime } from '../../lib/domainHelpers';
import { formatMoney } from '../../lib/formatters';
import {
  useAlertHistoryQuery,
  useAllAlertsHistoryQuery,
  useCreateEarlyWarningMutation,
  useEarlyWarningsQuery,
  useUpdateEarlyWarningMutation,
} from './alertsApi';

const ALERT_TABS = [
  { key: 'inbox', label: 'Open' },
  { key: 'critical', label: 'Critical / High' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: 'history', label: 'Alert History' },
];

const CATEGORY_OPTIONS = [
  { key: 'all', label: 'Toutes catégories' },
  { key: 'material_shortage', label: 'Rupture matériaux' },
  { key: 'construction_delay', label: 'Retard chantier' },
  { key: 'budget_overrun', label: 'Dépassement budget' },
  { key: 'delivery_risk', label: 'Risque livraison' },
  { key: 'supplier_risk', label: 'Risque fournisseur' },
  { key: 'equipment_risk', label: 'Équipement / Location' },
  { key: 'invoice_mismatch', label: 'Écart facture' },
  { key: 'data_quality', label: 'Qualité données' },
];

const SEVERITY_BADGE = {
  critical: { tone: 'danger', label: 'Critical' },
  high: { tone: 'warning', label: 'High' },
  medium: { tone: 'amber', label: 'Medium' },
  low: { tone: 'blue', label: 'Low' },
};

const DEPT_LABELS = {
  procurement: 'Achats / Approvisionnement',
  pm: 'Direction Travaux / Chantier',
  finance: 'Finance & Contrôle Coûts',
};

export default function AlertsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || '';
  const activeTab = searchParams.get('tab') || 'inbox';
  const severityFilter = searchParams.get('severity') || 'all';
  const categoryFilter = searchParams.get('category') || 'all';
  const searchQuery = searchParams.get('q') || '';

  const [showFilters, setShowFilters] = useState(true);
  const [analysisNotice, setAnalysisNotice] = useState('');

  // Alert Details Modal
  const [detailAlert, setDetailAlert] = useState(null);

  // Human-confirmed Mitigation Modal
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [actionNotes, setActionNotes] = useState('');
  const [actionError, setActionError] = useState('');

  const { data, isLoading, error, refetch } = useEarlyWarningsQuery({
    projectId,
    tab: activeTab === 'history' ? 'all' : activeTab,
    category: categoryFilter,
    severity: severityFilter,
    search: searchQuery,
  });

  const { data: allHistory = [], isLoading: historyLoading } = useAllAlertsHistoryQuery(
    activeTab === 'history'
  );
  const { data: selectedAlertHistory = [] } = useAlertHistoryQuery(detailAlert?.id);

  const runAnalysis = useCreateEarlyWarningMutation();
  const updateAlert = useUpdateEarlyWarningMutation();

  const items = data?.items || [];
  const allItems = data?.allItems || items;
  const projects = data?.projects || [];

  const kpis = useMemo(() => {
    const openList = allItems.filter((a) => ['open', 'acknowledged'].includes(a.backendStatus));
    const criticalCount = openList.filter((a) => a.severity === 'critical').length;
    const costExposure = openList.reduce((sum, a) => sum + Number(a.impactAmount || 0), 0);
    const scheduleDays = openList.reduce((sum, a) => sum + Number(a.impactDays || 0), 0);
    return {
      openCount: openList.length,
      criticalCount,
      costExposure,
      scheduleDays,
    };
  }, [allItems]);

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next);
  }

  async function handleRunAnalysis() {
    setAnalysisNotice('');
    try {
      const res = await runAnalysis.mutateAsync(projectId ? { project_id: projectId } : {});
      setAnalysisNotice(
        `Analyse terminée : ${res?.alerts_raised_or_refreshed ?? 0} signal(s) évalué(s) sur ${res?.projects_analyzed ?? 1} chantier(s).`
      );
    } catch (err) {
      setAnalysisNotice(err?.message || "Erreur lors de l'analyse.");
    }
  }

  async function handleConfirmMitigation() {
    if (!confirmTarget) return;
    setActionError('');
    try {
      await updateAlert.mutateAsync({
        alertId: confirmTarget.row.id,
        action: confirmTarget.action,
        notes: actionNotes,
      });
      if (detailAlert?.id === confirmTarget.row.id) {
        setDetailAlert(null);
      }
      setConfirmTarget(null);
      setActionNotes('');
    } catch (err) {
      setActionError(err?.message || 'Unable to update alert.');
    }
  }

  function handleExportCsv() {
    const headers = [
      'Title',
      'Category',
      'Severity',
      'Status',
      'Project',
      'Department',
      'Reason',
      'Impact Days',
      'Impact Amount (DZD)',
      'Recommended Action',
      'Detected At',
    ];
    const rows = items.map((a) => [
      a.title,
      a.category,
      a.severity,
      a.backendStatus,
      a.projectName,
      DEPT_LABELS[a.ownerRole] || a.ownerRole,
      a.reason,
      a.impactDays,
      formatMoney(a.impactAmount),
      a.recommendedAction,
      a.raisedAt,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ontrack-alert-center.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = [
    {
      key: 'alert',
      label: 'Alert & Recommended Action',
      render: (row) => (
        <div className="flex items-start gap-3.5 max-w-md">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
            {row.code}
          </span>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setDetailAlert(row)}
              className="text-left font-semibold text-slate-900 hover:text-teal-700 hover:underline cursor-pointer"
            >
              {row.title}
            </button>
            <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
              {row.costCode} · {DEPT_LABELS[row.ownerRole] || row.ownerRole}
            </div>
            <div className="text-xs text-slate-600 line-clamp-2">{row.reason}</div>
            <div className="text-xs text-emerald-700 line-clamp-1">
              <span className="font-medium">Action:</span> {row.recommendedAction}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'severity',
      label: 'Severity',
      render: (row) => {
        const cfg = SEVERITY_BADGE[row.severity] || SEVERITY_BADGE.medium;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'project',
      label: 'Project',
      render: (row) => <span className="text-slate-700">{row.projectName}</span>,
    },
    {
      key: 'impact',
      label: 'Impact (Days & DZD)',
      render: (row) => (
        <div className="text-xs font-semibold text-slate-900 tabular-nums">
          <span>{row.impactDays} days</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className={row.impactAmount > 0 ? 'text-rose-600' : 'text-slate-700'}>
            {formatMoney(row.impactAmount)}
          </span>
        </div>
      ),
    },
    {
      key: 'raised',
      label: 'Detected',
      render: (row) => <span className="text-xs text-slate-500 tabular-nums">{row.raisedAt}</span>,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            title="Inspect alert details"
            onClick={() => setDetailAlert(row)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
          >
            <Eye className="h-4 w-4" />
          </button>

          {row.backendStatus === 'resolved' ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 pl-1">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          ) : (
            <ActionMenu
              ariaLabel={`Actions for ${row.title}`}
              items={[
                {
                  label: 'Acknowledge risk',
                  hidden: row.backendStatus !== 'open',
                  onClick: () => {
                    setActionError('');
                    setConfirmTarget({ row, action: 'acknowledge' });
                  },
                },
                {
                  label: 'Confirm & resolve',
                  tone: 'success',
                  onClick: () => {
                    setActionError('');
                    setConfirmTarget({ row, action: 'resolve' });
                  },
                },
                {
                  label: 'Dismiss alert',
                  onClick: () => {
                    setActionError('');
                    setConfirmTarget({ row, action: 'dismiss' });
                  },
                },
              ]}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            Intelligent Alert Center
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Surveillance proactive des ruptures matériaux, retards, dérives budgétaires, fournisseurs et engins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            className="min-h-[44px] sm:min-h-[40px]"
            onClick={handleRunAnalysis}
            loading={runAnalysis.isPending}
          >
            <RefreshCw className="h-4 w-4" />
            Run Project Analysis
          </Button>
        </div>
      </div>

      {analysisNotice && (
        <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          {analysisNotice}
        </div>
      )}

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Unresolved Alerts
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.openCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Critical Severity
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {kpis.criticalCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Cost Exposure
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.costExposure)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Schedule Days At Risk
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.scheduleDays} days
          </div>
        </div>
      </div>

      {/* Main Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {ALERT_TABS.map((tab) => {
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
                {tab.key === 'history' && <History className="h-3.5 w-3.5" />}
                <span>{tab.label}</span>
                {tab.key === 'inbox' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.inboxCount ?? 0}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === 'history' ? (
          <div className="p-6">
            <h2 className="text-sm font-semibold text-slate-900">
              Historique d&apos;audit des alertes (AuditLog)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Traçabilité immuable des détections, mises à jour, acquittements et résolutions.
            </p>
            <div className="mt-4 divide-y divide-slate-100">
              {historyLoading ? (
                <div className="py-8 text-center text-xs text-slate-400">Chargement de l&apos;historique...</div>
              ) : allHistory.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">Aucun événement d&apos;alerte enregistré.</div>
              ) : (
                allHistory.map((ev) => (
                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <Badge
                        tone={
                          ev.action === 'resolved' || ev.action === 'auto_resolved'
                            ? 'success'
                            : ev.action === 'raised'
                              ? 'danger'
                              : 'blue'
                        }
                      >
                        {ev.action}
                      </Badge>
                      <span className="font-mono text-[11px] text-slate-500">
                        {String(ev.entity_id).slice(0, 8)}
                      </span>
                      <span className="text-slate-700">
                        {ev.after?.title || ev.after?.status || ev.after?.reason || ''}
                      </span>
                    </div>
                    <span className="text-slate-400 tabular-nums">{formatDateTime(ev.created_at)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="w-full sm:max-w-xs">
                <Input
                  icon={Search}
                  placeholder="Search early warning..."
                  value={searchQuery}
                  onChange={(e) => updateParam('q', e.target.value)}
                  aria-label="Search early warning"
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
                  aria-label="Export early warnings CSV"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
                  onClick={handleExportCsv}
                >
                  <Upload className="h-4 w-4 text-slate-500" />
                </Button>
              </div>
            </div>

            {showFilters && (
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">Project:</span>
                  <select
                    value={projectId}
                    onChange={(e) => updateParam('project_id', e.target.value)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
                  >
                    <option value="">All projects</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">Category:</span>
                  <select
                    value={categoryFilter}
                    onChange={(e) => updateParam('category', e.target.value)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-500 mr-1">Severity:</span>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'critical', label: 'Critical' },
                    { key: 'high', label: 'High' },
                    { key: 'medium', label: 'Medium' },
                    { key: 'low', label: 'Low' },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => updateParam('severity', opt.key)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        severityFilter === opt.key
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 border border-[#CBD5E1] hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <Table
              columns={columns}
              data={items}
              isLoading={isLoading}
              error={error}
              onRetry={() => refetch()}
              emptyTitle="No early warning alerts in this view"
              emptyDescription="All cost, schedule, and supply alerts matching your filters have been mitigated."
              emptyAction={
                <Button
                  variant="primary"
                  onClick={() => {
                    updateParam('q', '');
                    updateParam('severity', 'all');
                    updateParam('category', 'all');
                    updateParam('tab', 'inbox');
                  }}
                >
                  Reset filters
                </Button>
              }
              renderMobileCard={(row) => (
                <AlertCard
                  alert={row}
                  onReview={(item) => setDetailAlert(item)}
                />
              )}
            />
          </>
        )}
      </div>

      {/* Alert Details Modal */}
      <Modal
        isOpen={Boolean(detailAlert)}
        onClose={() => setDetailAlert(null)}
        maxWidthClass="max-w-3xl"
        title={detailAlert?.title || 'Détails de l’alerte'}
        subtitle={
          detailAlert
            ? `${detailAlert.projectName} · ${detailAlert.costCode} · ${DEPT_LABELS[detailAlert.ownerRole] || detailAlert.ownerRole}`
            : ''
        }
        footer={
          detailAlert && (
            <>
              <Button variant="secondary" onClick={() => setDetailAlert(null)}>
                Fermer
              </Button>
              {detailAlert.backendStatus === 'open' && (
                <Button
                  variant="secondary"
                  onClick={() => setConfirmTarget({ row: detailAlert, action: 'acknowledge' })}
                >
                  Acknowledge
                </Button>
              )}
              {detailAlert.backendStatus !== 'resolved' && (
                <Button
                  variant="primary"
                  onClick={() => setConfirmTarget({ row: detailAlert, action: 'resolve' })}
                >
                  Resolve Alert
                </Button>
              )}
            </>
          )
        }
      >
        {detailAlert && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">Severity</div>
                <div className="mt-1">
                  <Badge tone={(SEVERITY_BADGE[detailAlert.severity] || SEVERITY_BADGE.medium).tone} dot>
                    {(SEVERITY_BADGE[detailAlert.severity] || SEVERITY_BADGE.medium).label}
                  </Badge>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">Status</div>
                <div className="mt-1 font-semibold capitalize text-slate-900">
                  {detailAlert.backendStatus}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">Impact Délai</div>
                <div className="mt-1 font-semibold text-slate-900 tabular-nums">
                  {detailAlert.impactDays} jours
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">Impact Financier</div>
                <div className="mt-1 font-semibold text-rose-600 tabular-nums">
                  {formatMoney(detailAlert.impactAmount)}
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div>
                <span className="font-semibold text-slate-800">Constat déterministe : </span>
                <span className="text-slate-600">{detailAlert.reason}</span>
              </div>
              <div>
                <span className="font-semibold text-emerald-700">Action recommandée : </span>
                <span className="text-slate-800">{detailAlert.recommendedAction}</span>
              </div>
              {Object.keys(detailAlert.payload || {}).length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Données justificatives (Backend)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(detailAlert.payload).map(([k, v]) => (
                      <span
                        key={k}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700"
                      >
                        {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {selectedAlertHistory.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Historique de cette alerte
                </div>
                <div className="space-y-1.5">
                  {selectedAlertHistory.map((h) => (
                    <div key={h.id} className="flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        <strong className="uppercase text-slate-800">{h.action}</strong>
                        {h.after?.status ? ` → ${h.after.status}` : ''}
                      </span>
                      <span className="tabular-nums text-slate-400">{formatDateTime(h.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Human-Confirmed Mitigation Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={
          confirmTarget?.action === 'acknowledge'
            ? 'Acknowledge early warning'
            : confirmTarget?.action === 'dismiss'
              ? 'Dismiss alert'
              : 'Confirm mitigation & resolve alert'
        }
        subtitle={
          confirmTarget
            ? `${confirmTarget.row.projectName} · ${confirmTarget.row.costCode}`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={updateAlert.isPending}
              onClick={handleConfirmMitigation}
            >
              {confirmTarget?.action === 'acknowledge'
                ? 'Confirm acknowledgement'
                : confirmTarget?.action === 'dismiss'
                  ? 'Confirm dismiss'
                  : 'Confirm & resolve'}
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <div className="space-y-4">
            {actionError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {actionError}
              </div>
            )}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Severity</span>
                <Badge
                  tone={(SEVERITY_BADGE[confirmTarget.row.severity] || SEVERITY_BADGE.medium).tone}
                  dot
                >
                  {(SEVERITY_BADGE[confirmTarget.row.severity] || SEVERITY_BADGE.medium).label}
                </Badge>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Reason: </span>
                <span className="text-slate-600">{confirmTarget.row.reason}</span>
              </div>
            </div>

            <Input
              label="Audit confirmation / reason note"
              placeholder="Document owner & mitigation decision..."
              value={actionNotes}
              onChange={(e) => setActionNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
