import { useEffect, useState } from 'react';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';

export const ALGERIAN_WILAYAS = [
  'Adrar',
  'Chlef',
  'Laghouat',
  'Oum El Bouaghi',
  'Batna',
  'Béjaïa',
  'Biskra',
  'Béchar',
  'Blida',
  'Bouira',
  'Tamanrasset',
  'Tébessa',
  'Tlemcen',
  'Tiaret',
  'Tizi Ouzou',
  'Alger',
  'Djelfa',
  'Jijel',
  'Sétif',
  'Saïda',
  'Skikda',
  'Sidi Bel Abbès',
  'Annaba',
  'Guelma',
  'Constantine',
  'Médéa',
  'Mostaganem',
  "M'Sila",
  'Mascara',
  'Ouargla',
  'Oran',
  'El Bayadh',
  'Illizi',
  'Bordj Bou Arréridj',
  'Boumerdès',
  'El Tarf',
  'Tindouf',
  'Tissemsilt',
  'El Oued',
  'Khenchela',
  'Souk Ahras',
  'Tipaza',
  'Mila',
  'Aïn Defla',
  'Naâma',
  'Aïn Témouchent',
  'Ghardaïa',
  'Relizane',
  'Timimoun',
  'Bordj Badji Mokhtar',
  'Ouled Djellal',
  'Béni Abbès',
  'In Salah',
  'In Guezzam',
  'Touggourt',
  'Djanet',
  "El M'Ghair",
  'El Meniaa',
  'Aflou',
  'Barika',
  'El Kantara',
  'Bir El Ater',
  'El Aricha',
  'Ksar Chellala',
  'Aïn Ouessara',
  'Messaad',
  'Ksar El Boukhari',
  'Bou Saâda',
  'El Abiodh Sidi Cheikh',
];

const CONTRACT_TYPES = [
  'Marché Public',
  'Promotion Immobilière',
  'Équipement Public',
  'Tertiaire Privé',
  'Industriel / VRD',
  'Sous-traitance',
];

function buildInitialState(initialData, defaultLead) {
  return {
    opportunityName: initialData?.opportunityName || '',
    clientName: initialData?.clientName || '',
    marketRef: initialData?.marketRef || '',
    contractType: initialData?.contractType || 'Marché Public',
    name: initialData?.name || '',
    wilaya: initialData?.wilaya || 'Alger',
    commune: initialData?.commune || '',
    budget: initialData?.budget ? String(initialData.budget) : '',
    lead: initialData?.lead || defaultLead || 'Chef de Projet',
    status: initialData?.status || 'on_track',
    startDate: initialData?.startDate || '',
    endDate: initialData?.endDate || '',
    notes: initialData?.notes || '',
  };
}

export default function ChantierFormModal({
  isOpen,
  onClose,
  onSubmit,
  isPending = false,
  initialData = null,
  defaultLead = 'Chef de Projet',
}) {
  const isEditing = Boolean(initialData?.id);
  const [form, setForm] = useState(() => buildInitialState(initialData, defaultLead));
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setForm(buildInitialState(initialData, defaultLead));
      setFormError('');
    }
  }, [isOpen, initialData, defaultLead]);

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (!form.opportunityName.trim()) {
      setFormError("Le nom de l'opportunité / appel d'offres est requis.");
      return;
    }
    if (!form.name.trim()) {
      setFormError('Le nom du chantier est requis.');
      return;
    }
    const parsedBudget = Number(form.budget);
    if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      setFormError('Le montant du marché / budget (DZD) doit être supérieur à 0.00.');
      return;
    }

    try {
      await onSubmit({
        opportunityName: form.opportunityName.trim(),
        clientName: form.clientName.trim() || "Maître d'ouvrage",
        marketRef: form.marketRef.trim(),
        contractType: form.contractType,
        name: form.name.trim(),
        wilaya: form.wilaya,
        commune: form.commune.trim(),
        budget: Number(parsedBudget.toFixed(2)),
        lead: form.lead.trim() || defaultLead,
        status: form.status,
        startDate: form.startDate,
        endDate: form.endDate,
        notes: form.notes.trim(),
      });
    } catch (err) {
      setFormError(err?.message || "Impossible d'enregistrer le chantier.");
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      title={isEditing ? 'Modifier le chantier & opportunité' : 'Nouveau chantier & opportunité'}
      subtitle="Renseignez les informations commerciales de l'opportunité, la localisation et le budget DZD."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="chantier-opportunity-form"
            variant="primary"
            loading={isPending}
          >
            {isEditing ? 'Enregistrer les modifications' : 'Créer & activer le chantier'}
          </Button>
        </>
      }
    >
      <form id="chantier-opportunity-form" onSubmit={handleSubmit} className="space-y-5">
        {formError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {formError}
          </div>
        )}

        {/* Section 1: Opportunité & Marché */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            1. Opportunité &amp; Marché
          </div>
          <Input
            label="Nom de l'opportunité / Appel d'offres"
            required
            placeholder="ex. AO-2026-24 · Réalisation 250 Logements & VRD"
            value={form.opportunityName}
            onChange={(e) => updateField('opportunityName', e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Maître d'ouvrage / Client"
              placeholder="ex. OPGI Alger Est"
              value={form.clientName}
              onChange={(e) => updateField('clientName', e.target.value)}
            />
            <Input
              label="N° Marché / Contrat"
              placeholder="ex. M-2026/084"
              inputClassName="font-mono text-xs"
              value={form.marketRef}
              onChange={(e) => updateField('marketRef', e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">Nature du marché</label>
              <select
                value={form.contractType}
                onChange={(e) => updateField('contractType', e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {CONTRACT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Section 2: Chantier & Localisation */}
        <div className="space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            2. Chantier &amp; Localisation
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Nom du chantier"
              required
              placeholder="ex. Résidence Les Oliviers"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">Wilaya</label>
              <select
                value={form.wilaya}
                onChange={(e) => updateField('wilaya', e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {ALGERIAN_WILAYAS.map((w, idx) => (
                  <option key={w} value={w}>
                    {String(idx + 1).padStart(2, '0')} - {w}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Commune / Zone"
              placeholder="ex. Sidi Abdellah · ZHUN"
              value={form.commune}
              onChange={(e) => updateField('commune', e.target.value)}
            />
          </div>
        </div>

        {/* Section 3: Budget, Délais & Pilotage */}
        <div className="space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            3. Budget (DZD), Délais &amp; Pilotage
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Montant Marché / Budget (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="950000000.00"
              inputClassName="tabular-nums"
              value={form.budget}
              onChange={(e) => updateField('budget', e.target.value)}
            />
            <Input
              label="Chef de projet"
              required
              value={form.lead}
              onChange={(e) => updateField('lead', e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">Statut initial</label>
              <select
                value={form.status}
                onChange={(e) => updateField('status', e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="on_track">En cours (On track)</option>
                <option value="planning">Planification (Planning)</option>
                <option value="at_risk">À surveiller (At risk)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Date ODS / Démarrage"
              type="date"
              value={form.startDate}
              onChange={(e) => updateField('startDate', e.target.value)}
            />
            <Input
              label="Livraison prévisionnelle"
              type="date"
              value={form.endDate}
              onChange={(e) => updateField('endDate', e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="chantier-notes" className="text-xs font-medium text-slate-700">
              Informations complémentaires / Notes
            </label>
            <textarea
              id="chantier-notes"
              rows={2}
              placeholder="Précisions techniques, lots inclus, exigences CTC ou conditions du marché..."
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
