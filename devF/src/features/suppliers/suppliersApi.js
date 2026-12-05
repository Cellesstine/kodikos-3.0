import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';
import { formatShortDate } from '../../lib/domainHelpers';

function parseTermsDays(paymentTerms) {
  const m = String(paymentTerms || '').match(/\d+/);
  return m ? Number(m[0]) : 30;
}

export function useSuppliersQuery({ status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['suppliers', { status, search, page }],
    queryFn: async () => {
      const [supRes, docsRes, posRes] = await Promise.all([
        api.get('/suppliers/suppliers/'),
        api.get('/suppliers/supplier-documents/').catch(() => ({ results: [] })),
        api.get('/procurement/purchase-orders/').catch(() => ({ results: [] })),
      ]);

      const rawSuppliers = unwrapList(supRes);
      const rawDocs = unwrapList(docsRes);
      const pos = unwrapList(posRes);

      // Fetch scorecards in parallel for real OTIF
      const scorecards = await Promise.all(
        rawSuppliers.map((s) =>
          api
            .get(`/insights/suppliers/${s.id}/scorecard/`)
            .then((sc) => [s.id, sc])
            .catch(() => [s.id, { lines: 0, otif: null }])
        )
      );
      const scorecardMap = Object.fromEntries(scorecards);

      const supMap = Object.fromEntries(rawSuppliers.map((s) => [s.id, s]));

      const mappedSuppliers = rawSuppliers.map((s) => {
        const supPos = pos.filter(
          (po) => po.supplier === s.id && !['closed', 'cancelled'].includes(po.status)
        );
        const openValue = supPos.reduce(
          (sum, po) =>
            sum +
            (po.lines || []).reduce(
              (ls, l) => ls + Number(l.qty || 0) * Number(l.unit_price || 0),
              0
            ),
          0
        );
        const sc = scorecardMap[s.id];
        const otif =
          sc && sc.otif !== null && sc.otif !== undefined ? Math.round(Number(sc.otif) * 100) : 95;
        const uiStatus = s.status === 'approved' ? 'approved' : 'review_due';

        return {
          id: s.id,
          code: (s.name || 'SP').slice(0, 2).toUpperCase(),
          name: s.name,
          category: s.tax_id || 'Fournisseur BTP',
          status: uiStatus,
          backendStatus: s.status,
          preferred: s.status === 'approved',
          otif,
          openOrders: supPos.length,
          openValue,
          paymentTerms: `Virement ${s.payment_terms_days || 30}j`,
        };
      });

      const now = new Date();
      const mappedDocs = rawDocs.map((d) => {
        const sup = supMap[d.supplier];
        const expDate = d.expires_on ? new Date(d.expires_on) : null;
        const expiresInDays = expDate
          ? Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
          : 365;
        const docStatus =
          expiresInDays <= 15
            ? 'expiring_soon'
            : expiresInDays <= 45
              ? 'review_due'
              : 'verified';
        return {
          id: d.id,
          supplierId: d.supplier,
          supplierName: sup?.name || 'Fournisseur',
          docType: d.doc_type,
          expiresInDays,
          expiryDate: formatShortDate(d.expires_on),
          status: docStatus,
        };
      });

      const q = search.trim().toLowerCase();
      const items = mappedSuppliers.filter((s) => {
        const okStatus = !status || status === 'all' || s.status === status;
        const okQ =
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q);
        return okStatus && okQ;
      });

      const docs = mappedDocs.filter(
        (d) =>
          !q ||
          d.supplierName.toLowerCase().includes(q) ||
          d.docType.toLowerCase().includes(q)
      );

      return {
        items,
        docs,
        total: mappedSuppliers.length,
      };
    },
  });
}

export function useCreateSupplierMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const taxId = `NIF-${Date.now().toString().slice(-6)}`;
      return api.post('/suppliers/suppliers/create/', {
        name: payload.name,
        tax_id: taxId,
        status: payload.preferred === false ? 'pending' : 'approved',
        payment_terms_days: parseTermsDays(payload.paymentTerms),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmSupplierActionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ targetId, action }) => {
      if (action === 'approve_supplier') {
        return api.patch(`/suppliers/suppliers/${targetId}/`, { status: 'approved' });
      }
      if (action === 'flag_review') {
        return api.patch(`/suppliers/suppliers/${targetId}/`, { status: 'pending' });
      }
      if (action === 'verify_doc') {
        const nextYear = new Date();
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        return api.patch(`/suppliers/supplier-documents/${targetId}/`, {
          expires_on: nextYear.toISOString().slice(0, 10),
        });
      }
      return { ok: true };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
