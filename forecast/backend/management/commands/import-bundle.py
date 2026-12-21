import json
import zipfile
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db.utils import IntegrityError

from backend.models.bundles import Bundle, BundleAlertSource, BundleSource


class Command(BaseCommand):
    """Import serialized version of a given bundle (created using the export-bundle command)."""

    help = "Import a serialized bundle that was created using export-bundle command."

    def add_arguments(self, parser):
        """Define arguments for the management command."""
        parser.add_argument(
            "path_to_archive",
            type=str,
            help="Path to the archived/serialized bundle file"
        )

        parser.add_argument(
            "--overwrite",
            help="Set this flag if you wish to overwrite any existing matching models from the bundle.",
            action="store_true",
            default=False
        )


    def handle(self, *args, **options):
        """Handle the import bundle management command."""
        # First, validate that the file exists:
        file_path = Path(options["path_to_archive"])
        if not file_path.is_file():
            raise CommandError(f"Could not locate an archive file at {file_path}") # noqa: TRY003

        try:
            with zipfile.ZipFile(file_path, "r") as zf:
                bundle_json = zf.read("bundle.json").decode("utf-8")
                sources_json = zf.read("sources.json").decode("utf-8")
                alerts_json = zf.read("alerts.json").decode("utf-8")

                # Even though the source bundle json is represented as a list,
                # we expect it to only have a single value: a record of a single
                # named bundle that was serialized
                bundle_record = json.loads(bundle_json)[0]

                # If the overwrite flag was passed, we should see if there is
                # an existing bundle with the given name, and, if so, we delete
                # it an all related fields
                if options["overwrite"]:
                    did_overwrite = False
                    existing = Bundle.objects.filter(name=bundle_record["fields"]["name"]).first()
                    if existing:
                        existing.delete()
                        did_overwrite = True

                # Now create the new bundle record from the serialized data
                # and immediately save it, so we can link bundle source records to
                # its foreign key
                bundle = Bundle.objects.create(**bundle_record["fields"])
                bundle.save()

                # Now we add each of the sources as a source record
                # with a relation to the parent bundle
                source_records = json.loads(sources_json)
                for source_record in source_records:
                    del source_record["fields"]["bundle"]
                    source = BundleSource.objects.create(bundle=bundle, **source_record["fields"])
                    source.save()

                # Add each of the alert sources as an alerts source record
                # with a relation to the parent bundle
                source_alert_records = json.loads(alerts_json)
                for record in source_alert_records:
                    del record["fields"]["bundle"]
                    source = BundleAlertSource.objects.create(bundle=bundle, **record["fields"])
                    source.save()

                # Report to the user the success
                message = f"Successfully loaded bundle '{bundle.name}' "
                message += f"with {bundle.source.count()} associated sources "
                if options["overwrite"]:
                    message += "(overwrite requested "
                    if did_overwrite:
                        message += "and deleted the existing bundle"
                    else:
                        message += "but no existing bundle found"
                    message += ")"
                self.stdout.write(message)
        except IntegrityError:
            message = ("Encountered a db IntegrityError! The bundle might already exist in your database." +
            " Consider using the --overwrite flag.\n Original Message: {e}")
            raise CommandError(message) # noqa: B904
        except Exception as e:
            raise CommandError(e) # noqa: B904
