import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import { formatDateTime } from '../../lib/domainHelpers';
import { useCompany } from './CompanyContext';
import { useAuditLogsQuery } from './coreApi';

const TABS = [
  { key: 'companies', label: 'Entreprises (Tenant)' },
  { key: 'audit', label: "Journal d'audit" },
];

export default function CompanyWorkspaceModal({
  isOpen,
  onClose,
  initialTab = 'companies',
  onCompanyChanged,
}) {
  const {
    company,
    companies,
    coreStatus,
    isSyncing,
    selectCompany,
    createCompany,
    renameCompany,
    deleteCompany,
    refreshCompanies,
  } = useCompany();

  const [activeTab, setActiveTab] = useState(initialTab);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState(null);

  const {
    data: auditData,
    isLoading: auditLoading,
    error: auditError,
    refetch: refetchAudit,
  } = useAuditLogsQuery({
    companyId: company?.id,
    entity: entityFilter,
    enabled: isOpen && activeTab === 'audit' && Boolean(company?.id),
  });

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setRenameValue(company?.name || '');
      setFeedback(null);
    }
  }, [isOpen, initialTab, company?.name]);

  async function handleCreate(e) {
    e.preventDefault();
    const trimmed = newCompanyName.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: "Veuillez saisir le nom de l'entreprise." });
      return;
    }
    setBusyAction('create');
    setFeedback(null);
    try {
      const created = await createCompany(trimmed);
      setNewCompanyName('');
      setFeedback({
        type: 'success',
        message: `Entreprise "${created.name}" créée et activée.`,
      });
      onCompanyChanged?.(created);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || "Impossible de créer l'entreprise.",
      });
    } finally {
      setBusyAction('');
    }
  }

  async function handleRename(e) {
    e.preventDefault();
    if (!company?.id) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Le nom ne peut pas être vide.' });
      return;
    }
    setBusyAction('rename');
    setFeedback(null);
    try {
      const updated = await renameCompany(company.id, trimmed);
      setFeedback({
        type: 'success',
        message: `Entreprise renommée en "${updated.name}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || "Impossible de renommer l'entreprise.",
      });
    } finally {
      setBusyAction('');
    }
  }

  async function handleDelete(target) {
    setBusyAction(`delete-${target.id}`);
    setFeedback(null);
    try {
      const switchedTo = await deleteCompany(target.id);
      setFeedback({
        type: 'success',
        message: `Entreprise "${target.name}" supprimée.`,
      });
      if (target.id === company?.id) {
        onCompanyChanged?.(switchedTo);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err?.message ||
          "Suppression impossible : cette entreprise contient encore des données liées.",
      });
    } finally {
      setBusyAction('');
    }
  }

  const auditItems = auditData?.items || [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      title="Espace Entreprise & Core"
      subtitle="Gestion multi-entreprises (X-Company-Id) et piste d'audit backend."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      <div className="space-y-5">
        {/* Core API Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-700" />
            <span className="font-semibold text-slate-800">Core API</span>
            {coreStatus?.status === 200 ? (
              <Badge tone="success">Connecté · {coreStatus.routes?.length || 0} modules</Badge>
            ) : (
              <Badge tone="warning">Statut non vérifié</Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            loading={isSyncing}
            onClick={() => refreshCompanies()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Synchroniser
          </Button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {activeTab === 'companies' ? (
          <div className="space-y-5">
            {/* Create new company */}
            <form onSubmit={handleCreate} className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Créer une entreprise
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="ex. EURL Travaux Atlas"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  className="flex-1"
                />
                <Button
                  type="submit"
                  variant="primary"
                  loading={busyAction === 'create'}
                  className="shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Créer &amp; Activer
                </Button>
              </div>
            </form>

            {/* Rename active company */}
            {company?.id && (
              <form
                onSubmit={handleRename}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Entreprise active
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">{company.id}</span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="flex-1"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    loading={busyAction === 'rename'}
                    className="shrink-0"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Renommer
                  </Button>
                </div>
              </form>
            )}

            {/* List companies */}
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Entreprises enregistrées ({companies.length})
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {companies.map((item) => {
                  const isActive = item.id === company?.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                        isActive
                          ? 'border-slate-900 bg-slate-900/5'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          selectCompany(item);
                          onCompanyChanged?.(item);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                      >
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isActive
                              ? 'bg-slate-900 text-orange-400'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {item.name}
                            </span>
                            {isActive && (
                              <Badge tone="success">
                                <Check className="h-3 w-3" />
                                Active
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">{item.id}</div>
                        </div>
                      </button>

                      {companies.length > 1 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Supprimer ${item.name}`}
                          loading={busyAction === `delete-${item.id}`}
                          onClick={() => handleDelete(item)}
                          className="text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Input
                placeholder="Filtrer par entité (ex. PurchaseOrder, Activity)..."
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                className="flex-1"
              />
              <Button variant="secondary" size="sm" onClick={() => refetchAudit()}>
                <RefreshCw className="h-3.5 w-3.5" />
                Actualiser
              </Button>
            </div>

            {auditLoading ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Chargement du journal d&apos;audit...
              </div>
            ) : auditError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
                {auditError.message || "Erreur lors du chargement du journal d'audit."}
              </div>
            ) : auditItems.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Aucune entrée d&apos;audit enregistrée pour cette entreprise.
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {auditItems.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone="neutral">{entry.entity}</Badge>
                        <span className="font-semibold text-slate-900">{entry.action}</span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      ID: {entry.entity_id}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
