import zipfile

from django.core import serializers
from django.core.management.base import BaseCommand, CommandError

from backend.models.bundles import Bundle


class Command(BaseCommand):
    """Export (dumpdata) serialized version data for a given bundle."""

    help = "Export a serialized version of a given named bundle."

    def add_arguments(self, parser):
        """Define arguments for the management command."""
        parser.add_argument(
            "bundle_name",
            type=str,
            help="Name of the bundle to export"
        )

    def handle(self, *args, **options):
        """Handle the export bundle management command."""
        # First, we see if a bundle with the given name even exists
        bundle = Bundle.objects.prefetch_related("source").filter(name=options["bundle_name"])
        if not bundle.first():
            raise CommandError(f"Could not find any bundle with name '{options["bundle_name"]}'") # noqa: TRY003

        # Now that we are sure we have a bundle, let's attempt to serialize
        try:
            serialized_bundle = serializers.serialize("json", bundle, indent=2)
            sources = bundle.first().source.all()
            serialized_sources = serializers.serialize("json", sources, indent=2)
            alerts = bundle.first().alerts_source.all()
            serialized_alerts = serializers.serialize("json", alerts, indent=2)

            archive_filename = f"{options["bundle_name"]}.zip"
            with zipfile.ZipFile(archive_filename, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
                zf.writestr("bundle.json", serialized_bundle)
                zf.writestr("sources.json", serialized_sources)
                zf.writestr("alerts.json", serialized_alerts)

            self.stdout.write(f"Exported bundle '{options["bundle_name"]}' as {archive_filename}")
        except Exception as e:
            raise CommandError(e) # noqa: B904

