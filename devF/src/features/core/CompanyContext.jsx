import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getCompanyId, setCompanyId } from '../../lib/api';
import { queryClient } from '../../lib/queryClient';
import {
  CORE_QUERY_KEYS,
  DEFAULT_COMPANY_NAME,
  createCompanyRequest,
  deleteCompanyRequest,
  fetchAllCompanies,
  fetchCoreStatus,
  updateCompanyRequest,
} from './coreApi';

const CompanyContext = createContext(null);

function resolvePreferredCompany(companies) {
  if (!companies || companies.length === 0) return null;
  const savedId = getCompanyId();
  if (savedId) {
    const byId = companies.find((c) => c.id === savedId);
    if (byId) return byId;
  }
  const byDefaultName = companies.find(
    (c) => c.name.toLowerCase() === DEFAULT_COMPANY_NAME.toLowerCase()
  );
  return byDefaultName || companies[0];
}

export function CompanyProvider({ children }) {
  const [company, setCompany] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [coreStatus, setCoreStatus] = useState(null);
  const [isReady, setIsReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState(null);
  const retryAttemptRef = useRef(0);

  const syncWithBackend = useCallback(async ({ invalidateAfter = false } = {}) => {
    setIsSyncing(true);
    setError(null);
    try {
      const [statusData, list] = await Promise.all([
        fetchCoreStatus().catch(() => null),
        fetchAllCompanies(),
      ]);

      let nextCompanies = list;
      let resolved = resolvePreferredCompany(nextCompanies);

      if (!resolved) {
        resolved = await createCompanyRequest({ name: DEFAULT_COMPANY_NAME });
        nextCompanies = resolved ? [resolved] : [];
      }

      if (resolved?.id) {
        setCompanyId(resolved.id);
      }

      retryAttemptRef.current = 0;
      setCoreStatus(statusData);
      setCompanies(nextCompanies);
      setCompany(resolved);
      queryClient.setQueryData(CORE_QUERY_KEYS.companies, nextCompanies);
      if (statusData) {
        queryClient.setQueryData(CORE_QUERY_KEYS.status, statusData);
      }
      if (invalidateAfter) {
        queryClient.invalidateQueries({
          predicate: (query) => query.queryKey?.[0] !== 'core',
        });
      }
      return resolved;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setIsSyncing(false);
      setIsReady(true);
    }
  }, []);

  useEffect(() => {
    syncWithBackend();
  }, [syncWithBackend]);

  useEffect(() => {
    if (!error || error?.code !== 'BACKEND_UNREACHABLE') return undefined;
    if (retryAttemptRef.current >= 3) return undefined;

    const delayMs = 1500 * (retryAttemptRef.current + 1);
    const timer = setTimeout(() => {
      retryAttemptRef.current += 1;
      syncWithBackend({ invalidateAfter: true });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [error, syncWithBackend]);

  const selectCompany = useCallback(
    (target) => {
      const targetObj =
        typeof target === 'string' ? companies.find((c) => c.id === target) : target;
      if (!targetObj?.id) return;
      setCompanyId(targetObj.id);
      setCompany(targetObj);
      queryClient.invalidateQueries({
        predicate: (query) => query.queryKey?.[0] !== 'core',
      });
    },
    [companies]
  );

  const createCompany = useCallback(async (name) => {
    const created = await createCompanyRequest({ name });
    if (created?.id) {
      setCompanyId(created.id);
      setCompanies((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setCompany(created);
      queryClient.invalidateQueries();
    }
    return created;
  }, []);

  const renameCompany = useCallback(
    async (id, name) => {
      const updated = await updateCompanyRequest({ id, name });
      setCompanies((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (company?.id === updated.id) {
        setCompany(updated);
      }
      queryClient.invalidateQueries({ queryKey: CORE_QUERY_KEYS.companies });
      return updated;
    },
    [company?.id]
  );

  const deleteCompany = useCallback(
    async (id) => {
      await deleteCompanyRequest(id);
      const remaining = companies.filter((c) => c.id !== id);
      let nextList = remaining;
      let nextActive = company?.id === id ? resolvePreferredCompany(remaining) : company;

      if (!nextActive) {
        nextActive = await createCompanyRequest({ name: DEFAULT_COMPANY_NAME });
        nextList = nextActive ? [nextActive] : [];
      }

      if (nextActive?.id) {
        setCompanyId(nextActive.id);
      }

      setCompanies(nextList);
      setCompany(nextActive);
      queryClient.invalidateQueries();
      return nextActive;
    },
    [companies, company]
  );

  const value = useMemo(
    () => ({
      company,
      companyId: company?.id || getCompanyId() || '',
      companies,
      coreStatus,
      isReady,
      isSyncing,
      error,
      selectCompany,
      createCompany,
      renameCompany,
      deleteCompany,
      refreshCompanies: () => syncWithBackend({ invalidateAfter: true }),
    }),
    [
      company,
      companies,
      coreStatus,
      isReady,
      isSyncing,
      error,
      selectCompany,
      createCompany,
      renameCompany,
      deleteCompany,
      syncWithBackend,
    ]
  );

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F1F5F9] text-sm font-medium text-slate-500">
        Initialisation de l&apos;espace Ontrack...
      </div>
    );
  }

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

export function useCompany() {
  const ctx = useContext(CompanyContext);
  if (!ctx) {
    throw new Error('useCompany must be used inside a CompanyProvider');
  }
  return ctx;
}
