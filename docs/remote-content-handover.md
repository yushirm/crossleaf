# Remote content pilot

Crossleaf still opens its bundled demo, a local JSON file, or a compiled library folder. **Open remote pilot library** adds an explicit, same-origin download in the hosted Study Desk. It asks for the pilot access key and keeps the downloaded corpus in memory. The app opens the release only after every pack passes byte-length, SHA-256, schema, reference, evidence and rights checks. Failed or superseded remote loads leave the current corpus available. The public demo and local import require no key.

## Cloudflare resources

| Resource | Purpose |
|---|---|
| `crossleaf-content-pilot` Worker | Hosts allowlisted Study Desk static files and the authenticated read API on the account's existing Workers subdomain. Preview URLs are disabled. |
| `crossleaf-reader-releases-pilot` R2 Standard | Private. Stores reader packs, immutable versioned manifests and the current manifest. This is the Worker's sole R2 binding. |
| `crossleaf-source-archive-pilot` R2 Standard | Private. Stores approved originals and indexes by digest. No Worker binding or browser download route. |

R2 has no public development URL, custom domain or CORS policy requirement. The Worker accepts a 64-character random hex bearer key in the Authorization header. Only the current manifest and its pack hashes are readable. A shared key suits a controlled pilot, with rotation revoking access for its holders as a group. Use a separate identity and distribution review before offering a larger or per-reader restricted collection. Static assets use ordinary browser revalidation. Reader responses, including errors, use `private, no-store`. Once a reader downloads a pack, releasing or revoking access cannot retract those bytes.

The API returns `401` for failed authentication, `404` for unknown routes and pack hashes outside the active manifest, `405` for methods other than GET or HEAD, and `503` for a missing release, missing pack or disabled secret. Responses expose neither internal R2 errors nor cross-origin read headers. Authentication failures do not access R2.

## Deploy and check privacy

Use Node 22+, Python 3.11+ and Wrangler 4.171.0. On a fresh account, verify the plan and shared R2 allowance before provisioning. Get approval before creating chargeable capacity or changing a plan. This pilot uses the existing Workers subdomain and R2 subscription. Cloudflare gives Standard storage 10 GB-month, 1 million Class A operations and 10 million Class B operations per month, with free egress. Workers Free allows 100,000 invocations per day and 10 ms CPU per invocation. Direct static assets are free and unlimited. R0 is the target within shared allowances. R2 Standard can bill overages, so check account-wide usage before larger or recurring uploads. The synthetic exercise stores under 10 KiB across both buckets. D1 and Pages are unnecessary for this deployment. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)

```powershell
wrangler whoami
wrangler r2 bucket list
wrangler pages project list
wrangler d1 list
wrangler r2 bucket dev-url get crossleaf-reader-releases-pilot
wrangler r2 bucket dev-url get crossleaf-source-archive-pilot
wrangler r2 bucket domain list crossleaf-reader-releases-pilot
wrangler r2 bucket domain list crossleaf-source-archive-pilot
wrangler deploy --dry-run
wrangler deploy
wrangler secret put CROSSLEAF_CONTENT_TOKEN
```

Use `r2 bucket create NAME --storage-class Standard` only for the dedicated missing buckets when approved. Use the URL printed by `wrangler deploy`. Keep the key in a local secret store or a Git-ignored file. Use a random 32-byte value encoded as lowercase hex. The Git-ignored local pilot files are `.dev.vars.pilot` and `.dev.vars.pilot-url`. The static allowlist lives in `prototype/.assetsignore`. Add new browser runtime modules to it explicitly. Keep QA fixtures, package metadata and all private materials outside the deployed asset set.

## Stage, activate and roll back

The operator needs `CLOUDFLARE_ACCOUNT_ID` and a Cloudflare API token with permission to read and write the two dedicated buckets. Keep both in the process environment, with no values in command history or Git. An authenticated Wrangler 4.171.0 session can supply its current token for the same account. Capture `wrangler auth token --json` in a shell variable and read its `token` field without displaying the response. The R2 uploads use the Cloudflare HTTPS API and verify stored bytes by downloading them. [R2 Objects API](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/objects/)

```powershell
node scripts/content_release.mjs plan synthetic-v1
node scripts/content_release.mjs stage synthetic-v1
node scripts/content_release.mjs activate <v1-release-sha256>
node scripts/content_release.mjs stage synthetic-v2
node scripts/content_release.mjs activate <v2-release-sha256>
node scripts/content_release.mjs activate <v1-release-sha256>
```

The stage command returns the release ID and counts of uploaded and reused artifacts. It checks remote bytes even when reusing an object. It creates the immutable version-1 manifest only after all objects match their hashes. Its SHA-256 is the release ID. Activate rechecks the manifest and all referenced bytes in both buckets, validates the reader corpus, and replaces `active.json` with one R2 write. The Worker uses that manifest as the entire delivery allowlist. A failed stage can leave unreferenced objects for a later retry. Activation is last verified writer wins, so coordinate promotions and rollbacks when multiple operators are publishing. A browser opening a release during a change may need to retry. It will only load matching pack bytes. Rollback repeats the same verification against the earlier ID. Keep verified versions until an approved retention change. [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/)

Set `CROSSLEAF_PILOT_URL` and `CROSSLEAF_CONTENT_TOKEN` in the process environment to run `node scripts/verify_remote_pilot.mjs synthetic-v1`. Other arguments are `synthetic-v2` and `inactive`. The smoke test exercises static revalidation, asset exclusions, HTTP errors, authentication, archive and staged-pack isolation, the release checksum and the same loader used by the browser. Unit tests also exercise interrupted stages, corrupt bytes and cancellation.

On 4 December 2026, both R2 private-access checks passed. Before activation the deployed API returned `503` with a valid key. Re-staging v1 uploaded zero artifacts. Staging v2 reused both archive objects and uploaded one new pack. The endpoint remained on v1 until promotion, served v2, then served v1 after rollback. Static CSS revalidated with `304`. The local browser suite exercised both file and folder import, and the local loader verified all 48 current private packs. The published pilot remains synthetic.

## Publisher material

See the [edition eligibility report](remote-content-rights.md). Publisher material requires the user's explicit approval and edition- and artifact-specific scope. Run the local eligibility inventory first. Store approval records and the exact files under a private directory outside Git. Preserve provenance when preparing any cleared serving copy of a pack. The current compiler output is marked local or restricted, and the remote reader requires documented public redistribution for its packs even though the pilot uses a key.

`node scripts/content_release.mjs plan approved --approved-spec <file>` validates a private manifest. Its format is version 1 with an `artifacts` array. Each artifact carries `kind` (`pack`, `source` or `index`), an exact lowercase `sha256`, a relative `file` under the private manifest directory and an `approvals` array covering each applicable `edition` ID. Each approval records `decision: "host"`, a rights evidence reference in `evidence`, the explicit operator approval reference in `userApproval` and the matching `scope`. Use `public-redistribution` for browser packs and `private-cloud-storage` for source and index artifacts. These are operator attestations. Review their evidence before staging. The same `--approved-spec` is required on activation or rollback of a publisher release. Archive permission alone does not clear excerpts, indexes or a reader pack. Keep originals and indexes with unresolved rights in the local library.

Before publishing repository changes, check the actual author and committer of every proposed commit for GitHub noreply addresses and inspect the staged filenames and diff. Use an isolated checkout of current main. Keep environment files, full rights reports, account identifiers and private materials out of the PR.
