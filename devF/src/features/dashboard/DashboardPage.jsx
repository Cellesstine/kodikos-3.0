import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Layers,
  Plus,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useCompany } from '../core/CompanyContext';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Modal from '../../components/Modal';
import { isUuid } from '../../lib/api';
import { formatMoney } from '../../lib/formatters';
import { usePortfolioIntelligenceQuery } from './dashboardApi';

export default function DashboardPage() {
  const { company } = useCompany();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedProjectId = searchParams.get('project_id') || '';

  const [quickAddOpen, setQuickAddOpen] = useState(false);

  const {
    data: portfolioIntel,
    isLoading,
    error,
    refetch,
  } = usePortfolioIntelligenceQuery(30);

  const portKpis = portfolioIntel?.kpis || {};
  const portfolioProjects = portfolioIntel?.projects || [];
  const activeProject =
    (isUuid(requestedProjectId) && portfolioProjects.find((p) => p.id === requestedProjectId)) ||
    portfolioProjects.find((p) => p.status !== 'closed') ||
    portfolioProjects[0] ||
    null;

  const totalBudget = Number(portKpis.total_budget || 0);
  const committed = Number(portKpis.committed || 0);
  const committedPct = totalBudget > 0 ? Math.round((committed / totalBudget) * 100) : 0;

  const workspaceLabel = company?.name || 'Ontrack BTP';

  function buildTarget(path, extraParams = {}) {
    const qs = new URLSearchParams();
    const targetProjectId = activeProject?.id || '';
    if (targetProjectId) qs.set('project_id', targetProjectId);
    for (const [key, val] of Object.entries(extraParams)) {
      if (val !== undefined && val !== null && val !== '') {
        qs.set(key, String(val));
      }
    }
    const query = qs.toString();
    return query ? `${path}?${query}` : path;
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white px-6 py-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-teal-400">
              {activeProject?.wilaya || 'Alger'} · DZD
            </span>
            <span className="text-xs font-medium text-slate-500">
              {activeProject?.name || 'Aucun chantier actif'}
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
            {workspaceLabel}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pilotage financier DQE, engagements achats et contrôle chantier.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="primary"
            className="min-h-[44px] sm:min-h-[40px]"
            onClick={() => setQuickAddOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Quick add
          </Button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50/90 p-5 text-rose-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Unable to load site dashboard</span>
                  <span className="rounded-md bg-rose-100 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-700">
                    {(error?.error || error)?.code || 'DASHBOARD_ERROR'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-rose-700">
                  {(error?.error || error)?.message || 'Unable to retrieve portfolio telemetry.'}
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[44px] sm:min-h-[36px]"
              onClick={() => refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && !error && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
              />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && portfolioProjects.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-2xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Layers className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No projects recorded in this workspace yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Create a construction project or import a BOQ baseline to initialize cost tracking and
            site progress monitoring.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Button variant="primary" onClick={() => navigate('/projects')}>
              Create project
            </Button>
          </div>
        </div>
      )}

      {/* Main Dashboard Content */}
      {!isLoading && !error && portfolioProjects.length > 0 && (
        <>
          {/* 4 Clean Executive KPI Tiles */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Active Projects &amp; Progress
                </span>
                <Badge tone="teal">{portKpis.overall_progress_pct ?? 0}%</Badge>
              </div>
              <div className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {portKpis.active_projects ?? 0} chantiers actifs
              </div>
              <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {portKpis.predicted_delays ?? 0} chantier(s) avec retard prévu
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Total Budget
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                  <Wallet className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(totalBudget)}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-teal-600" />
                Restant: {formatMoney(portKpis.remaining_budget ?? 0)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Actual Spending &amp; Committed
                </span>
                <Badge tone="blue">{committedPct}%</Badge>
              </div>
              <div className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(portKpis.actual_spend ?? 0)}
              </div>
              <div className="mt-1.5 text-xs text-teal-700 font-medium tabular-nums">
                Engagé BC: {formatMoney(committed)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Open &amp; Critical Alerts
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                  <AlertTriangle className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {portKpis.open_alerts ?? 0} ouvertes
              </div>
              <div className="mt-1.5 text-xs font-medium text-rose-600 tabular-nums">
                {portKpis.critical_alerts ?? 0} critique(s) · Risque global:{' '}
                <span className="uppercase">{portfolioIntel?.overall_risk || 'low'}</span>
              </div>
            </div>
          </div>

          {/* Project Health */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Project Health</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Avancement planifié vs réel, consommation budget et fin prévue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/projects')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                Chantiers <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {portfolioProjects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => navigate(`/dashboard?project_id=${p.id}`)}
                  className={`rounded-xl border p-3.5 text-xs transition-colors cursor-pointer ${
                    p.id === activeProject?.id
                      ? 'border-teal-600 bg-teal-50/30'
                      : 'border-slate-200/80 bg-slate-50/70 hover:border-teal-600'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-bold text-slate-500 mr-1.5">
                        {p.code}
                      </span>
                      <span className="font-semibold text-slate-900">{p.name}</span>
                      <span className="ml-2 text-[11px] text-slate-400">{p.wilaya}</span>
                    </div>
                    <Badge
                      tone={
                        p.risk_level === 'critical'
                          ? 'danger'
                          : p.risk_level === 'high'
                            ? 'warning'
                            : p.risk_level === 'medium'
                              ? 'amber'
                              : 'success'
                      }
                      dot
                    >
                      {p.risk_level}
                    </Badge>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px] text-slate-600 sm:grid-cols-4">
                    <div>
                      Réel: <strong className="text-slate-900 tabular-nums">{p.actual_progress_pct}%</strong>
                    </div>
                    <div>
                      Planifié: <strong className="tabular-nums">{p.planned_progress_pct}%</strong>
                    </div>
                    <div>
                      Budget: <strong className="tabular-nums">{p.budget_consumed_pct}%</strong>
                    </div>
                    <div className="sm:text-right">
                      Fin prévue: <strong className="tabular-nums">{p.predicted_completion_date || 'N/A'}</strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Quick Add Modal */}
      <Modal
        isOpen={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        title="Quick add workflow"
        subtitle={`Jump directly to a site action for ${activeProject?.name || 'votre chantier'}.`}
        footer={
          <Button variant="secondary" onClick={() => setQuickAddOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {[
            {
              title: 'New Purchase Request (DA)',
              desc: 'Raise DA against BOQ cost code',
              to: '/procurement',
            },
            {
              title: 'Record Stock Movement',
              desc: 'Log site delivery or zone issue',
              to: '/materials',
            },
            {
              title: 'Log Gate Delivery (BL)',
              desc: 'Verify Bon de Livraison at site gate',
              to: '/deliveries',
            },
            {
              title: 'Certify Situation de Travaux',
              desc: 'Update lot progress & monthly valuation',
              to: '/progress',
            },
          ].map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                navigate(buildTarget(item.to));
              }}
              className="flex min-h-[64px] items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition-colors hover:border-teal-600 hover:bg-teal-50/40 cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                <div className="mt-0.5 text-xs text-slate-500">{item.desc}</div>
              </div>
              <TrendingUp className="h-4 w-4 shrink-0 text-teal-700" />
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
