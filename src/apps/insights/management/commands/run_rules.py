from django.core.management.base import BaseCommand
from apps.insights import rules
from apps.projects.models import Project


class Command(BaseCommand):
    help = "Evaluate all alert rules for active projects (run periodically via cron/scheduler)."

    def add_arguments(self, parser):
        parser.add_argument("--project", type=str, help="Optional project UUID to analyze.")
        parser.add_argument("--company", type=str, help="Optional company UUID to scope analysis.")

    def handle(self, *args, **options):
        qs = Project.objects.filter(status="active").select_related("company")
        if options.get("company"):
            qs = qs.filter(company_id=options["company"])
        if options.get("project"):
            qs = qs.filter(pk=options["project"])

        for p in qs:
            count = rules.run_all(p)
            self.stdout.write(f"{p.code} ({p.company.name}): {count} active findings evaluated")
