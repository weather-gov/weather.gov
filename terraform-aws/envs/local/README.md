# MiniStack local overlay

Ministack mirrors our dev environment; indeed, most terraform files are symlinks
to dev, with the exception of these files:

- [ministack_override.tf](ministack_override.tf): custom ministack override rules. 
- [ministack.tf](ministack.tf): local-only resources meant to mimic a NEC environment. 

NB: NEC provides a lot of services for us so if we want to emulate an AWS
environment locally we must also stub out these NEC services via these two files.

## Keeping local and dev aligned

- If you add a new dev Terraform file, add a relative symlink here.
- Do not link dev's backend cache, state files, or datasets.
- For local variable values use `local.auto.tfvars` in this directory.

The local database password is public and disposable. It must never be used in
AWS. See the [MiniStack guide](../../../docs/dev/ministack.md) for setup.
