import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Construction,
  FileSpreadsheet,
  HardHat,
  HelpCircle,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Ruler,
  Search,
  Settings2,
  ShieldAlert,
  Warehouse,
} from 'lucide-react';
import { useCompany } from '../features/core/CompanyContext';
import CompanyWorkspaceModal from '../features/core/CompanyWorkspaceModal';
import { getInitials } from '../lib/formatters';
import ChantierFormModal from '../features/projects/ChantierFormModal';
import {
  useAlertsQuery,
  useCreateProjectMutation,
  useProjectsQuery,
  useUpdateProjectStatusMutation,
} from '../features/projects/projectsApi';
import Button from './Button';
import Input from './Input';
import Modal from './Modal';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: Compass },
  { to: '/projects', label: 'Projects', icon: HardHat },
  { to: '/boq-budget', label: 'BOQ & Budget', icon: FileSpreadsheet },
  { to: '/procurement', label: 'Procurement', icon: Receipt },
  { to: '/deliveries', label: 'Deliveries & BL', icon: Package },
  { to: '/materials', label: 'Materials & Stock', icon: Warehouse },
  { to: '/progress', label: 'Progress & Situations', icon: Ruler },
  { to: '/suppliers', label: 'Suppliers', icon: Briefcase },
  { to: '/equipment', label: 'Equipment', icon: Construction },
  { to: '/alerts', label: 'Early Warning', icon: ShieldAlert, showAlertCount: true },
];

const MOBILE_NAV_ITEMS = [
  { to: '/dashboard', label: 'Home', icon: Compass },
  { to: '/projects', label: 'Projects', icon: HardHat },
  { to: '/procurement', label: 'POs', icon: Receipt },
  { to: '/deliveries', label: 'BLs', icon: Package },
  { to: '/alerts', label: 'Alerts', icon: ShieldAlert, showAlertCount: true },
];

/**
 * Ontrack logo matching the user-provided emblem:
 * Dark navy "O" ring wearing an orange safety hard-hat + "Ontrack" wordmark.
 */
export function OntrackLogo({ dark = true, showTagline = false, size = 'md' }) {
  const iconDim = size === 'lg' ? 44 : 36;
  return (
    <div className="flex items-center gap-3 px-1">
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Dark navy "O" ring */}
        <circle cx="22" cy="26" r="11.5" stroke="#0B1B36" strokeWidth="6.5" />
        {/* Orange construction hard-hat */}
        <path
          d="M10.5 16.5C10.5 10.6 15.6 6.2 22 6.2C28.4 6.2 33.5 10.6 33.5 16.5H10.5Z"
          fill="#F97316"
        />
        {/* Hard-hat crown ridge */}
        <rect x="19.6" y="4.8" width="4.8" height="10.5" rx="2.2" fill="#FB923C" />
        <path d="M16.2 9.2V14.5M27.8 9.2V14.5" stroke="#C2410C" strokeWidth="1.4" strokeLinecap="round" />
        {/* Hard-hat brim */}
        <rect x="8.2" y="15.2" width="27.6" height="3.2" rx="1.6" fill="#EA580C" />
      </svg>
      <div>
        <div
          className={`${size === 'lg' ? 'text-[22px]' : 'text-[17px]'} font-extrabold leading-tight tracking-tight ${
            dark ? 'text-[#0B1B36]' : 'text-white'
          }`}
        >
          Ontrack
        </div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {showTagline ? 'Construction & Procurement' : 'BTP & Cost Ops'}
        </div>
      </div>
    </div>
  );
}

export const ConstructlyLogo = OntrackLogo;

export default function Layout() {
  const {
    company,
    companies,
    coreStatus,
    error: coreError,
    isSyncing: companySyncing,
    selectCompany,
    refreshCompanies,
  } = useCompany();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: projectsData } = useProjectsQuery();
  const { data: alertsData } = useAlertsQuery();
  const createProject = useCreateProjectMutation();
  const updateProjectStatus = useUpdateProjectStatusMutation();

  const allProjects = projectsData?.allItems || projectsData?.items || [];
  // Completed chantiers must no longer remain in Chantier Actif
  const activeChantiers = allProjects.filter((p) => p.status !== 'completed');
  const completedProjectsCount =
    projectsData?.completedCount ?? allProjects.filter((p) => p.status === 'completed').length;
  const requestedProjectId = searchParams.get('project_id');
  const activeProject =
    activeChantiers.find((p) => p.id === requestedProjectId) ||
    activeChantiers[0] || {
      id: '',
      code: '--',
      name: 'Aucun chantier actif',
      wilaya: '',
    };

  const openAlertCount = alertsData?.openCount ?? 0;

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [addChantierOpen, setAddChantierOpen] = useState(false);
  const [finishChantierOpen, setFinishChantierOpen] = useState(false);
  const [finishNotes, setFinishNotes] = useState('');
  const [finishError, setFinishError] = useState('');

  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [companyModalTab, setCompanyModalTab] = useState('companies');
  const [globalSearch, setGlobalSearch] = useState('');
  const searchRef = useRef(null);
  const projectMenuRef = useRef(null);
  const companyMenuRef = useRef(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target)) {
        setProjectMenuOpen(false);
      }
      if (companyMenuRef.current && !companyMenuRef.current.contains(e.target)) {
        setCompanyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function selectProject(project) {
    const next = new URLSearchParams(searchParams);
    next.set('project_id', project.id);
    setSearchParams(next);
    setProjectMenuOpen(false);
  }

  async function handleCreateChantier(payload) {
    const created = await createProject.mutateAsync(payload);
    setAddChantierOpen(false);
    if (created?.id) {
      selectProject(created);
    }
  }

  async function handleFinishActiveChantier() {
    if (!activeProject?.id) return;
    setFinishError('');
    try {
      const finishedId = activeProject.id;
      await updateProjectStatus.mutateAsync({
        projectId: finishedId,
        status: 'completed',
        reason: finishNotes.trim() || 'Réception définitive / Chantier achevé',
      });
      const remaining = activeChantiers.filter((p) => p.id !== finishedId);
      const next = new URLSearchParams(searchParams);
      if (remaining[0]?.id) {
        next.set('project_id', remaining[0].id);
      } else {
        next.delete('project_id');
      }
      setSearchParams(next);
      setFinishChantierOpen(false);
      setFinishNotes('');
    } catch (err) {
      setFinishError(err?.message || 'Impossible de clôturer ce chantier.');
    }
  }

  function handleSwitchCompany(targetCompany) {
    selectCompany(targetCompany);
    const next = new URLSearchParams(searchParams);
    next.delete('project_id');
    setSearchParams(next);
    setCompanyMenuOpen(false);
  }

  function buildNavTo(basePath) {
    const pid = searchParams.get('project_id');
    return pid ? `${basePath}?project_id=${encodeURIComponent(pid)}` : basePath;
  }

  function handleGlobalSearchKeyDown(e) {
    if (e.key === 'Enter' && globalSearch.trim()) {
      const next = new URLSearchParams(searchParams);
      next.set('q', globalSearch.trim());
      const searchablePaths = [
        '/projects',
        '/boq-budget',
        '/procurement',
        '/deliveries',
        '/materials',
        '/progress',
        '/suppliers',
        '/equipment',
        '/alerts',
      ];
      if (searchablePaths.includes(location.pathname)) {
        setSearchParams(next);
      } else {
        navigate(`/projects?${next.toString()}`);
      }
    }
  }

  return (
    <div className="flex min-h-screen bg-[#F1F5F9] text-slate-900">
      {/* Desktop Sidebar — Fixed Architectural White Rail */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-[248px] md:shrink-0 md:flex-col md:justify-between md:overflow-y-auto border-r border-slate-200/90 bg-white px-3.5 py-5 text-slate-600">
        <div>
          <OntrackLogo dark />

          <div className="mt-7">
            <div className="px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Operations Suite
            </div>
            <nav className="mt-2 space-y-0.5" aria-label="Primary sidebar">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={buildNavTo(item.to)}
                    className={({ isActive }) =>
                      `group relative flex items-center justify-between rounded-lg px-3 py-2.5 text-[13px] font-medium transition-all ${
                        isActive
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex items-center gap-3">
                          <Icon
                            className={`h-[16px] w-[16px] shrink-0 ${
                              isActive
                                ? 'text-orange-400'
                                : 'text-slate-400 group-hover:text-slate-700'
                            }`}
                          />
                          <span>{item.label}</span>
                        </span>
                        {item.showAlertCount && openAlertCount > 0 && (
                          <span
                            className={`flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${
                              isActive
                                ? 'bg-rose-500 text-white'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {openAlertCount}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Help Desk Card */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div className="text-xs font-semibold text-slate-900">Support BTP &amp; DZD</div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Contrôle DQE, situations de travaux et validation financière.
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/90 bg-white/95 px-4 backdrop-blur-sm md:px-8">
          {/* Active Project Selector + Add Another Chantier */}
          <div className="relative" ref={projectMenuRef}>
            <button
              type="button"
              onClick={() => setProjectMenuOpen((v) => !v)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-2 py-1 text-left transition-colors hover:bg-slate-50 cursor-pointer"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-orange-400">
                {activeProject.code || 'SA'}
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Chantier Actif · DZD
                </div>
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {activeProject.name}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>
            </button>

            {projectMenuOpen && (
              <div className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Chantiers en cours ({activeChantiers.length})
                </div>
                <div className="max-h-64 overflow-y-auto space-y-0.5">
                  {activeChantiers.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-500">
                      Tous les chantiers sont terminés.
                    </div>
                  ) : (
                    activeChantiers.map((proj) => {
                      const selected = proj.id === activeProject.id;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => selectProject(proj)}
                          className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                            selected ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-xs font-semibold ${
                                selected
                                  ? 'bg-orange-500/20 text-orange-300'
                                  : 'border border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {proj.code}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-medium">{proj.name}</div>
                              {proj.wilaya && (
                                <div
                                  className={`text-[10px] ${
                                    selected ? 'text-slate-300' : 'text-slate-400'
                                  }`}
                                >
                                  {proj.wilaya}
                                </div>
                              )}
                            </div>
                          </div>
                          {selected && <Check className="h-4 w-4 shrink-0 text-orange-400" />}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Add Another Chantier & Finish Active Chantier */}
                <div className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setAddChantierOpen(true);
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-orange-600 transition-colors hover:bg-orange-50 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Ajouter un autre chantier
                  </button>
                  {activeProject?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setProjectMenuOpen(false);
                        setFinishError('');
                        setFinishChantierOpen(true);
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Terminer ce chantier (Achevé)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      navigate('/projects?status=completed');
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 cursor-pointer"
                  >
                    <span>Voir les projets terminés</span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                      {completedProjectsCount}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-3">
            <div className="relative hidden sm:flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <input
                ref={searchRef}
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={handleGlobalSearchKeyDown}
                placeholder="Search DQE, BC, BL..."
                aria-label="Global search"
                className="h-9 w-56 lg:w-64 rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-12 text-sm text-slate-800 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/15"
              />
              <kbd className="pointer-events-none absolute right-2.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                ⌘K
              </kbd>
            </div>

            <div className="relative" ref={companyMenuRef}>
              <button
                type="button"
                onClick={() => setCompanyMenuOpen((v) => !v)}
                aria-label="Company workspace menu"
                className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-left transition-colors hover:bg-slate-50 cursor-pointer"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-orange-400">
                  {getInitials(company?.name || 'Ontrack') || 'OT'}
                </span>
                <span className="hidden max-w-[160px] truncate text-xs font-semibold text-slate-800 md:inline">
                  {company?.name || 'Espace Entreprise'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {companyMenuOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Entreprise active · Core
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          coreStatus?.status === 200
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            coreStatus?.status === 200 ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        {coreStatus?.status === 200 ? 'API Core OK' : 'Hors ligne'}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-slate-900">
                      {company?.name || 'Aucune entreprise sélectionnée'}
                    </div>
                  </div>

                  {coreError && (
                    <div className="mx-1 mt-2 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">
                      <span className="truncate">Backend Core inaccessible</span>
                      <button
                        type="button"
                        onClick={() => refreshCompanies()}
                        disabled={companySyncing}
                        className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${companySyncing ? 'animate-spin' : ''}`} />
                        Réessayer
                      </button>
                    </div>
                  )}

                  {companies.length > 0 && (
                    <div className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto">
                      {companies.map((item) => {
                        const selected = item.id === company?.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSwitchCompany(item)}
                            className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                              selected
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Building2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  selected ? 'text-orange-400' : 'text-slate-400'
                                }`}
                              />
                              <span className="truncate">{item.name}</span>
                            </span>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0 text-orange-400" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCompanyMenuOpen(false);
                        setCompanyModalTab('companies');
                        setCompanyModalOpen(true);
                      }}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                    >
                      <Settings2 className="h-4 w-4 text-slate-500" />
                      Gérer les entreprises &amp; Audit
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-4 py-6 pb-24 md:px-8 md:py-7 md:pb-10">
          {coreError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
            >
              <div>
                <span className="font-semibold">Backend API inaccessible :</span>{' '}
                <span>{coreError?.message || 'Vérifiez que Django est démarré sur le port 8000.'}</span>
              </div>
              <button
                type="button"
                onClick={() => refreshCompanies()}
                disabled={companySyncing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${companySyncing ? 'animate-spin' : ''}`} />
                {companySyncing ? 'Connexion...' : 'Réessayer la connexion'}
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Add Another Chantier Modal (with Opportunité & Full Site Details) */}
      <ChantierFormModal
        isOpen={addChantierOpen}
        onClose={() => setAddChantierOpen(false)}
        onSubmit={handleCreateChantier}
        isPending={createProject.isPending}
        defaultLead={company?.name || 'Chef de Projet'}
      />

      {/* Core Company & Audit Workspace Modal */}
      <CompanyWorkspaceModal
        isOpen={companyModalOpen}
        onClose={() => setCompanyModalOpen(false)}
        initialTab={companyModalTab}
        onCompanyChanged={() => {
          const next = new URLSearchParams(searchParams);
          next.delete('project_id');
          setSearchParams(next);
        }}
      />

      {/* Finish Active Chantier Confirmation Modal */}
      <Modal
        isOpen={finishChantierOpen}
        onClose={() => setFinishChantierOpen(false)}
        title="Terminer ce chantier"
        subtitle={
          activeProject?.id
            ? `${activeProject.name} sera marqué comme achevé (100%) et retiré de Chantier Actif.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setFinishChantierOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="success"
              loading={updateProjectStatus.isPending}
              onClick={handleFinishActiveChantier}
            >
              Confirmer la clôture du chantier
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {finishError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {finishError}
            </div>
          )}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
            Une fois terminé, le chantier est archivé dans l&apos;onglet{' '}
            <strong className="text-slate-900">Completed</strong> de la page Projets et n&apos;apparaît
            plus dans la liste <strong className="text-slate-900">Chantier Actif</strong>.
          </div>
          <Input
            label="PV de réception / Motif de clôture"
            placeholder="ex. PV de réception provisoire validé, travaux 100% achevés"
            value={finishNotes}
            onChange={(e) => setFinishNotes(e.target.value)}
          />
        </div>
      </Modal>

      {/* Mobile Bottom Navigation (< 768px, >= 48px touch targets) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-slate-200 bg-white/95 px-1 py-1 backdrop-blur-md md:hidden"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={buildNavTo(item.to)}
              className={({ isActive }) =>
                `relative flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors ${
                  isActive ? 'bg-slate-900 text-white' : 'text-slate-500'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
              {item.showAlertCount && openAlertCount > 0 && (
                <span className="absolute right-2 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                  {openAlertCount}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
