import { useQuery } from '@tanstack/react-query';
import { useCompany } from '../core/CompanyContext';
import { api } from '../../lib/api';

export function usePortfolioIntelligenceQuery(horizonDays = 30) {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['portfolio-intelligence', companyId, horizonDays],
    enabled: Boolean(companyId),
    queryFn: () => api.get(`/insights/portfolio/intelligence/?horizon_days=${horizonDays}`),
    refetchInterval: 30000,
  });
}
