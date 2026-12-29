# Security policy

## Supported version

The latest commit on `main` is the supported version of this reference project.

## Reporting a vulnerability

Please do not open a public issue for a security vulnerability. Use GitHub's private vulnerability reporting flow for this repository, or contact Brian through the channels listed on [brianbuitrago.com](https://www.brianbuitrago.com/).

Include the affected route or component, a minimal reproduction, the expected impact, and any mitigation you already tested. I will acknowledge a complete report as soon as practical and keep remediation details private until a fix is available.

## Scope

Cache entries and pending fills are scoped to a tenant. The simulator accepts up to 4 KiB per request and limits clients to 120 requests per minute per IP.

Hashlane is a deterministic reference implementation with synthetic data. Reports about exposed real-world credentials or tenant data are out of scope because none should exist in this repository; finding either would still be treated as a priority defect.
