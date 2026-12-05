import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  Calendar,
  CheckCircle2,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { useCompany } from '../core/CompanyContext';
import ActionMenu from '../../components/ActionMenu';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import Table from '../../components/Table';
import { formatMoney } from '../../lib/formatters';
import ChantierFormModal from './ChantierFormModal';
import {
  useCreateProjectMutation,
  useProjectsQuery,
  useUpdateProjectMutation,
  useUpdateProjectStatusMutation,
} from './projectsApi';

const PORTFOLIO_TABS = [
  { key: 'active', label: 'Active' },
  { key: 'planning', label: 'Planning' },
  { key: 'completed', label: 'Completed' },
  { key: 'all', label: 'All projects' },
];

const STATUS_BADGE = {
  on_track: { tone: 'success', label: 'On track', bar: 'bg-teal-600' },
  at_risk: { tone: 'danger', label: 'At risk', bar: 'bg-rose-600' },
  planning: { tone: 'amber', label: 'Planning', bar: 'bg-emerald-500' },
  completed: { tone: 'neutral', label: 'Completed', bar: 'bg-slate-600' },
};

export default function ProjectsPage({ defaultTab = 'active' }) {
  const { company } = useCompany();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = searchParams.get('status') || defaultTab;
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [showFilterBar, setShowFilterBar] = useState(false);
  const [healthFilter, setHealthFilter] = useState('all');

  // Create / Edit Chantier Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);

  // View Chantier & Opportunité Details Modal state
  const [detailProject, setDetailProject] = useState(null);

  // Human-confirmed status change modal state
  const [statusModalProject, setStatusModalProject] = useState(null);
  const [nextStatus, setNextStatus] = useState('on_track');
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState('');

  const { data, isLoading, error, refetch } = useProjectsQuery({
    status: activeTab,
    search: searchQuery,
    health: activeTab === 'completed' ? 'all' : healthFilter,
    page,
  });

  const createProject = useCreateProjectMutation();
  const updateProject = useUpdateProjectMutation();
  const updateStatus = useUpdateProjectStatusMutation();

  const allProjectsCount = data?.total ?? (data?.items?.length || 0);
  const activeCountTab = data?.activeCount ?? 0;
  const completedCountTab = data?.completedCount ?? 0;

  const filteredItems = data?.items || [];

  const kpis = useMemo(() => {
    const items = data?.items || [];
    const totalBudget =
      data?.totalBudget ?? items.reduce((sum, p) => sum + Number(p.budget || 0), 0);
    const activeCount =
      data?.activeCount ??
      items.filter((p) => p.phase === 'Active' && p.status !== 'completed').length;
    const atRiskCount =
      data?.atRiskCount ?? items.filter((p) => p.status === 'at_risk').length;
    const avgProgress =
      data?.avgProgress ??
      (items.length > 0
        ? Math.round(items.reduce((sum, p) => sum + Number(p.progress || 0), 0) / items.length)
        : 0);
    return { totalBudget, activeCount, atRiskCount, avgProgress };
  }, [data]);

  function updateSearchParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (!value) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === 'status') setHealthFilter('all');
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  function handleExportCsv() {
    const headers = [
      'Code',
      'Chantier',
      'Opportunité',
      'Client / MOA',
      'N° Marché',
      'Wilaya',
      'Status',
      'Budget (DZD)',
      'Progress',
      'Project Lead',
    ];
    const rows = filteredItems.map((p) => [
      p.code,
      p.name,
      p.opportunityName || '',
      p.clientName || '',
      p.marketRef || '',
      p.wilaya || '',
      STATUS_BADGE[p.status]?.label || p.status,
      formatMoney(p.budget),
      `${p.progress}%`,
      p.lead,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ontrack-chantiers.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveChantier(payload) {
    if (editingProject?.id) {
      await updateProject.mutateAsync({
        projectId: editingProject.id,
        ...payload,
      });
    } else {
      await createProject.mutateAsync(payload);
    }
    setFormModalOpen(false);
    setEditingProject(null);
  }

  async function handleConfirmStatusChange() {
    if (!statusModalProject) return;
    setStatusError('');
    try {
      await updateStatus.mutateAsync({
        projectId: statusModalProject.id,
        status: nextStatus,
        reason: statusReason,
      });
      setStatusModalProject(null);
      setStatusReason('');
    } catch (err) {
      setStatusError(err?.message || 'Unable to update project status.');
    }
  }

  const columns = [
    {
      key: 'project',
      label: 'Chantier & Localisation',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-orange-400">
            {row.shortCode || row.code}
          </span>
          <div>
            <div className="font-semibold text-slate-900">{row.name}</div>
            <div className="text-xs text-slate-500">
              {row.wilaya}
              {row.commune ? ` · ${row.commune}` : ''}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'opportunity',
      label: 'Opportunité & Client',
      render: (row) => (
        <div className="max-w-xs">
          <div className="truncate font-medium text-slate-800">
            {row.opportunityName || row.name}
          </div>
          <div className="truncate text-xs text-slate-500">
            {row.clientName || "Maître d'ouvrage"}
            {row.marketRef ? ` · ${row.marketRef}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const badge = STATUS_BADGE[row.status] || STATUS_BADGE.planning;
        return (
          <Badge tone={badge.tone} dot>
            {badge.label}
          </Badge>
        );
      },
    },
    {
      key: 'budget',
      label: 'Budget (DZD)',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.budget)}</span>
      ),
    },
    {
      key: 'progress',
      label: activeTab === 'completed' ? 'Clôture & Réception' : 'Progress',
      render: (row) => {
        if (row.status === 'completed') {
          return (
            <div className="max-w-[200px] space-y-0.5 text-xs">
              <div className="font-semibold text-emerald-700 tabular-nums">
                100% · {row.completedAt || 'Achevé'}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                {row.statusReason || 'Réception définitive'}
              </div>
            </div>
          );
        }
        const barColor = STATUS_BADGE[row.status]?.bar || 'bg-teal-600';
        return (
          <div className="flex items-center gap-3">
            <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${Math.min(100, Math.max(0, row.progress))}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-slate-700 tabular-nums">
              {row.progress}%
            </span>
          </div>
        );
      },
    },
    {
      key: 'lead',
      label: 'Chef de projet',
      render: (row) => <span className="text-slate-600">{row.lead}</span>,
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
              label: 'Voir fiche opportunité',
              onClick: () => setDetailProject(row),
            },
            {
              label: 'Modifier les informations',
              onClick: () => {
                setEditingProject(row);
                setFormModalOpen(true);
              },
            },
            {
              label: 'Open BOQ & Budget',
              onClick: () => navigate(`/boq-budget?project_id=${encodeURIComponent(row.id)}`),
            },
            {
              label: 'Update health status',
              onClick: () => {
                setStatusError('');
                setStatusModalProject(row);
                setNextStatus(row.status);
              },
            },
            {
              label: 'Terminer le chantier',
              tone: 'success',
              hidden: row.status === 'completed',
              onClick: () => {
                setStatusError('');
                setStatusModalProject(row);
                setNextStatus('completed');
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-[1280px]">
      {/* Page Header (Clean, no dev Preview State clutter) */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            {activeTab === 'completed'
              ? 'Projets Terminés & Archivés'
              : 'Chantiers & Opportunités'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {activeTab === 'completed'
              ? 'Historique complet des chantiers achevés : marchés, budgets DZD, dépenses réelles et PV de réception.'
              : "Suivez vos marchés, maîtres d'ouvrage, budgets DZD et avancement des chantiers."}
          </p>
        </div>

        <Button
          variant="primary"
          className="min-h-[44px] sm:min-h-[40px]"
          onClick={() => {
            setEditingProject(null);
            setFormModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Nouveau chantier
        </Button>
      </div>

      {/* Construction Portfolio KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Montant Portefeuille (DZD)
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.totalBudget)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Chantiers Actifs
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.activeCount}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Chantiers À Risque
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {kpis.atRiskCount}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Avancement Moyen
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.avgProgress}%
          </div>
        </div>
      </div>

      {/* Main Content Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        {/* Tabs */}
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {PORTFOLIO_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => updateSearchParam('status', tab.key)}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-2 border-b-2 py-3.5 text-sm transition-colors cursor-pointer ${
                  isActive
                    ? 'border-slate-900 font-semibold text-slate-900'
                    : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                {tab.key === 'active' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {activeCountTab}
                  </span>
                )}
                {tab.key === 'completed' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                    {completedCountTab}
                  </span>
                )}
                {tab.key === 'all' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                    {allProjectsCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <Input
              icon={Search}
              placeholder="Rechercher chantier, opportunité, MOA..."
              value={searchQuery}
              onChange={(e) => updateSearchParam('q', e.target.value)}
              aria-label="Search portfolio"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px] sm:min-h-[40px]"
              onClick={() => setShowFilterBar((v) => !v)}
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-500" />
              Filters
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Export portfolio CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilterBar && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Health status:</span>
            {[
              { key: 'all', label: 'All' },
              { key: 'on_track', label: 'On track' },
              { key: 'at_risk', label: 'At risk' },
              { key: 'planning', label: 'Planning' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setHealthFilter(opt.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  healthFilter === opt.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-[#CBD5E1] hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Table / States */}
        <Table
          columns={columns}
          data={filteredItems}
          isLoading={isLoading}
          error={error}
          onRetry={refetch}
          onRowClick={(row) => setDetailProject(row)}
          emptyTitle="Aucun chantier ne correspond aux filtres"
          emptyDescription="Réinitialisez la recherche ou créez un nouveau chantier avec ses informations d'opportunité."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setHealthFilter('all');
                updateSearchParam('q', '');
                updateSearchParam('status', 'active');
              }}
            >
              Réinitialiser la vue
            </Button>
          }
          renderMobileCard={(row) => {
            const badge = STATUS_BADGE[row.status] || STATUS_BADGE.planning;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setDetailProject(row)}
                    className="flex min-h-[48px] items-center gap-3 text-left cursor-pointer"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-orange-400">
                      {row.shortCode || row.code}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{row.name}</div>
                      <div className="text-xs text-slate-500">
                        {row.opportunityName || row.lead}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {row.clientName} · {row.wilaya}
                      </div>
                    </div>
                  </button>
                  <Badge tone={badge.tone} dot>
                    {badge.label}
                  </Badge>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Montant Marché
                    </div>
                    <div className="text-sm font-semibold text-slate-900 tabular-nums">
                      {formatMoney(row.budget)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Avancement
                    </div>
                    <div className="text-sm font-semibold text-slate-900 tabular-nums">
                      {row.progress}%
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    className="flex-1 min-h-[48px]"
                    onClick={() =>
                      navigate(`/boq-budget?project_id=${encodeURIComponent(row.id)}`)
                    }
                  >
                    Open BOQ &amp; Budget
                  </Button>
                  {row.status !== 'completed' ? (
                    <Button
                      variant="success"
                      className="min-h-[48px]"
                      onClick={() => {
                        setStatusModalProject(row);
                        setNextStatus('completed');
                      }}
                    >
                      Terminer
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      className="min-h-[48px]"
                      onClick={() => {
                        setStatusModalProject(row);
                        setNextStatus(row.status);
                      }}
                    >
                      Status
                    </Button>
                  )}
                </div>
              </div>
            );
          }}
        />
      </div>

      {/* Create / Edit Chantier & Opportunité Modal */}
      <ChantierFormModal
        isOpen={formModalOpen}
        onClose={() => {
          setFormModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={handleSaveChantier}
        isPending={createProject.isPending || updateProject.isPending}
        initialData={editingProject}
        defaultLead={company?.name || 'Chef de Projet'}
      />

      {/* Chantier & Opportunité Details Modal */}
      <Modal
        isOpen={Boolean(detailProject)}
        onClose={() => setDetailProject(null)}
        maxWidthClass="max-w-2xl"
        title={detailProject?.name || 'Fiche chantier'}
        subtitle={
          detailProject
            ? `${detailProject.opportunityName || ''} · ${detailProject.marketRef || ''}`
            : ''
        }
        footer={
          detailProject && (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  const target = detailProject;
                  setDetailProject(null);
                  setEditingProject(target);
                  setFormModalOpen(true);
                }}
              >
                Modifier infos
              </Button>
              {detailProject.status !== 'completed' && (
                <Button
                  variant="success"
                  onClick={() => {
                    const target = detailProject;
                    setDetailProject(null);
                    setStatusModalProject(target);
                    setNextStatus('completed');
                  }}
                >
                  Terminer le chantier
                </Button>
              )}
              <Button
                variant="primary"
                onClick={() => {
                  const pid = detailProject.id;
                  setDetailProject(null);
                  navigate(`/boq-budget?project_id=${encodeURIComponent(pid)}`);
                }}
              >
                Ouvrir DQE &amp; Budget
              </Button>
            </>
          )
        }
      >
        {detailProject && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Opportunité &amp; Marché
              </div>
              <div className="text-sm font-semibold text-slate-900">
                {detailProject.opportunityName || detailProject.name}
              </div>
              <div className="grid grid-cols-1 gap-2 pt-1 text-xs sm:grid-cols-3">
                <div className="flex items-center gap-1.5 text-slate-600">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  <span>{detailProject.clientName || "Maître d'ouvrage"}</span>
                </div>
                <div className="font-mono text-slate-700">
                  Marché: {detailProject.marketRef || '—'}
                </div>
                <div className="text-slate-600">{detailProject.contractType || 'Marché Public'}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="flex items-center gap-1.5 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <MapPin className="h-3 w-3" /> Localisation
                </div>
                <div className="font-semibold text-slate-900">
                  Wilaya {detailProject.wilaya}
                  {detailProject.commune ? ` · ${detailProject.commune}` : ''}
                </div>
                <div className="text-slate-500">Chef de projet: {detailProject.lead}</div>
                <div className="text-slate-500 tabular-nums">
                  Sites: {detailProject.sitesCount || 0} · Activités:{' '}
                  {detailProject.completedActivitiesCount || 0}/{detailProject.activitiesCount || 0}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="flex items-center gap-1.5 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <Calendar className="h-3 w-3" /> Délais &amp; Synthèse Financière (DZD)
                </div>
                <div className="font-bold text-slate-900 tabular-nums">
                  Budget: {formatMoney(detailProject.budget)}
                </div>
                <div className="text-slate-600 tabular-nums">
                  Engagé: {formatMoney(detailProject.committed)} · Dépensé:{' '}
                  {formatMoney(detailProject.actualSpend)}
                </div>
                <div className="text-slate-500 tabular-nums">
                  {detailProject.startDate || 'ODS N/A'} → {detailProject.endDate || 'Fin N/A'}
                </div>
              </div>
            </div>

            {(detailProject.status === 'completed' || detailProject.statusReason) && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[10px] text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Clôture &amp; Réception du Chantier
                  </span>
                  {detailProject.completedAt && (
                    <span className="font-mono text-[11px] text-emerald-700">
                      Clôturé le {detailProject.completedAt}
                    </span>
                  )}
                </div>
                <div className="font-medium text-emerald-950">
                  {detailProject.statusReason || 'Réception définitive / Chantier achevé (100%)'}
                </div>
              </div>
            )}

            {detailProject.notes && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <div className="font-semibold text-slate-700 mb-1">Observations chantier</div>
                <p className="text-slate-600 leading-relaxed">{detailProject.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Human-Confirmed Status Change Modal */}
      <Modal
        isOpen={Boolean(statusModalProject)}
        onClose={() => setStatusModalProject(null)}
        title="Confirm project health update"
        subtitle={
          statusModalProject
            ? `${statusModalProject.name} — Baseline ${formatMoney(statusModalProject.budget)}`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setStatusModalProject(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={updateStatus.isPending}
              onClick={handleConfirmStatusChange}
            >
              Confirm status update
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {statusError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {statusError}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">Target health status</label>
            <select
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value)}
              className="h-10 rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="on_track">On track</option>
              <option value="at_risk">At risk</option>
              <option value="planning">Planning</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <Input
            label="Audit justification"
            placeholder="Reason for governance log..."
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
