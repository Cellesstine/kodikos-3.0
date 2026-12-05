import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';

export const DEFAULT_COMPANY_NAME = 'SARL BatiSud Algérie';

export const CORE_QUERY_KEYS = {
  status: ['core', 'status'],
  companies: ['core', 'companies'],
  company: (id) => ['core', 'company', id],
  auditLogs: (companyId, entity) => ['core', 'audit-logs', companyId || 'default', entity || 'all'],
};

function extractRelativePath(nextUrl) {
  if (!nextUrl) return null;
  try {
    const parsed = new URL(nextUrl);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return nextUrl.startsWith('/') ? nextUrl : `/${nextUrl}`;
  }
}

export async function fetchCoreStatus() {
  return api.get('/');
}

export async function fetchAllCompanies() {
  const all = [];
  let path = '/companies/';
  let guard = 0;

  while (path && guard < 20) {
    guard += 1;
    const res = await api.get(path);
    all.push(...unwrapList(res));
    path = extractRelativePath(res?.next);
  }

  return all;
}

export async function createCompanyRequest({ name }) {
  return api.post('/companies/create/', { name: name.trim() });
}

export async function updateCompanyRequest({ id, name }) {
  return api.patch(`/companies/${id}/`, { name: name.trim() });
}

export async function deleteCompanyRequest(id) {
  return api.delete(`/companies/${id}/`);
}

export async function fetchAuditLogs({ entity = '' } = {}) {
  const query = entity ? `?entity=${encodeURIComponent(entity)}` : '';
  const res = await api.get(`/audit-logs/${query}`);
  return {
    items: unwrapList(res),
    count: res?.count ?? unwrapList(res).length,
  };
}

export function useCoreStatusQuery(options = {}) {
  return useQuery({
    queryKey: CORE_QUERY_KEYS.status,
    queryFn: fetchCoreStatus,
    ...options,
  });
}

export function useCompaniesQuery(options = {}) {
  return useQuery({
    queryKey: CORE_QUERY_KEYS.companies,
    queryFn: fetchAllCompanies,
    ...options,
  });
}

export function useAuditLogsQuery({ companyId, entity = '', enabled = true } = {}) {
  return useQuery({
    queryKey: CORE_QUERY_KEYS.auditLogs(companyId, entity),
    queryFn: () => fetchAuditLogs({ entity }),
    enabled,
  });
}

export function useCreateCompanyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createCompanyRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CORE_QUERY_KEYS.companies });
    },
  });
}

export function useUpdateCompanyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updateCompanyRequest,
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: CORE_QUERY_KEYS.companies });
      if (variables?.id) {
        qc.invalidateQueries({ queryKey: CORE_QUERY_KEYS.company(variables.id) });
      }
    },
  });
}

export function useDeleteCompanyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteCompanyRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CORE_QUERY_KEYS.companies });
    },
  });
}
