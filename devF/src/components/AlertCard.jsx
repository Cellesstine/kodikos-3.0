import { AlertTriangle, ArrowRight, Clock, DollarSign } from 'lucide-react';
import Badge from './Badge';
import Button from './Button';
import { formatMoney } from '../lib/formatters';

const SEVERITY_CONFIG = {
  critical: { tone: 'danger', label: 'Critical', border: 'border-l-red-600' },
  high: { tone: 'danger', label: 'High', border: 'border-l-red-500' },
  medium: { tone: 'warning', label: 'Medium', border: 'border-l-amber-500' },
  low: { tone: 'blue', label: 'Low', border: 'border-l-blue-600' },
};

export default function AlertCard({ alert, onReview, className = '' }) {
  const severityKey = (alert?.severity || 'medium').toLowerCase();
  const severity = SEVERITY_CONFIG[severityKey] || SEVERITY_CONFIG.medium;

  const impactDays = Number(alert?.impactDays ?? alert?.impact_days ?? 0);
  const impactAmount = Number(alert?.impactAmount ?? alert?.impact_amount ?? 0);

  return (
    <div
      className={`rounded-2xl border border-slate-200 border-l-4 ${severity.border} bg-white p-4 shadow-2xs transition-shadow hover:shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 border border-red-200/70">
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={severity.tone} dot>
                {severity.label} severity
              </Badge>
              {alert?.projectName && (
                <span className="text-xs font-medium text-slate-500">{alert.projectName}</span>
              )}
              {alert?.costCode && (
                <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                  {alert.costCode}
                </span>
              )}
            </div>
            <h3 className="mt-1.5 text-sm font-semibold text-slate-900">
              {alert?.title || 'Early Warning Alert'}
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-medium text-slate-800">Reason: </span>
              {alert?.reason}
            </p>
          </div>
        </div>

        {onReview && (
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[40px] md:min-h-0"
            onClick={() => onReview(alert)}
          >
            Review & Confirm
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0 text-slate-400" />
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Schedule Impact
            </div>
            <div className="text-sm font-semibold text-slate-900 tabular-nums">
              {impactDays > 0 ? `+${impactDays} days` : `${impactDays} days`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <DollarSign className="h-4 w-4 shrink-0 text-slate-400" />
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Cost Impact
            </div>
            <div className="text-sm font-semibold text-red-600 tabular-nums">
              {formatMoney(impactAmount)}
            </div>
          </div>
        </div>

        <div className="sm:col-span-1">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Recommended Action
          </div>
          <div className="text-xs font-medium text-slate-800">
            {alert?.recommendedAction || alert?.recommended_action}
          </div>
        </div>
      </div>
    </div>
  );
}
