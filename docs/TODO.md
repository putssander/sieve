# To do

Priorities: **P1** next, **P2** soon, **P3** later. Methodological gaps come from [methods.md](methods.md)
(also in the app: Methods & guidance).

## P1: next

- [ ] **Local model presets** under Models & keys, each filling in the URL, showing the one-line CORS setting and
  testing the connection + model list:
  - [x] Ollama (`OLLAMA_ORIGINS=<site address>`, `http://localhost:11434/v1`) (connection card in Models & keys)
  - [x] LM Studio (enable CORS in the server settings, `http://localhost:1234/v1`)
  - [ ] mlx-lm on a Mac (`mlx_lm.server`, `http://localhost:8080/v1`)
  - [ ] vLLM on a GPU server (allowed origins option; HTTPS needed when the page is HTTPS and the server is not localhost)
  - [ ] Colab: job file route as the default (export → `colab/sieve_colab.ipynb` → import results); explain why a
        live tunnel is not recommended
  - [ ] Explain the browser's permission prompt for this device (as for the local helper)
- [x] **Purpose first in step 1: "What do you want to know, and why?"** Choices such as answer a question /
  map a field / background for my study / inform a guideline / stay up to date suggest the review type
  (systematic, scoping, rapid, narrative), the question framework (PICO, PCC), the reporting checklist
  (PRISMA 2020, PRISMA-ScR) and which steps are required. Sources: Munn et al. 2018 (BMC Med Res Methodol
  18:143), Grant & Booth 2009 (Health Info Libr J 26:91-108).
- [x] **Evidence scan mode ("Question first."):** done as *Quick scan* (`#/p/<id>/scan`, site/js/scan.js); question on the main page → protocol and search drafted →
  PubMed + Europe PMC live → AI title/abstract screening → open-access full texts → extraction table with
  quotes → PRISMA counts, summary and an explicit limitations box (open databases only, one AI screener,
  open-access texts only). About an hour with an API key. Label it an AI-assisted evidence scan, not a
  systematic review (rapid review guidance: Garritty et al. 2021, J Clin Epidemiol 130:13-22), and offer
  "continue as a scoping / systematic review" in the same project.
- [x] **Risk-of-bias / quality appraisal** with evidence quotes: RoB 2, ROBINS-I, QUADAS-2, PROBAST+AI, JBI qualitative
  (step 7 and the scan's Appraise stage).
- [x] QUADAS-3 (Ann Intern Med 2026; insufficient information level, overall for risk of bias and applicability),
  ROBINS-I V2 (draft of 20 Nov 2025: six domains, domain 1 "low except for uncontrolled confounding", no "no
  information"), PROBAST+AI with development (quality) and evaluation (risk of bias) parts, each with its own overall.
- [ ] Judgements per accuracy estimate (QUADAS-3) or per model and evaluation type (PROBAST+AI), not one per study.
- [x] **Second reviewer**: blind copy (same device or file), decisions file back, κ, consensus; dual mode in the scan
  with the AI as a check on records both excluded.
- [x] **GRADE / GRADE-CERQual** per outcome or finding, summary-of-findings table (step 8 and the scan).
- [x] **Auto mode**: question in, manuscript draft out, labelled UNVERIFIED AI DRAFT until the checks are done.
- [x] Recorded the appraisal, certainty and manuscript answers for the "writing" example: auto mode runs the whole
  example without a key; the stage-by-stage scan replays the appraisal drafts, and the summary and certainty draft also
  when you accept every appraisal draft.
- [x] Second reviewer for certainty ratings (rapid review rec. 23: a second person verifies, with or without changes);
  full-text screening in the team comparison (the blind copy opens on the full-text task).

- [x] Example scans with recorded answers (fingerprinted per input; edits → out of date → new call): "writing" recorded.
- [ ] Record more example scans (e.g. `climate`, `medication`) with `node tools/build-scan-example.mjs <id>`.
- [ ] Quick scan follow-ups:
  a "check a sample of AI exclusions" step (e.g. 10 random exclusions shown for a human decision) before the summary;
  an optional second AI screener with agreement shown in the scan.
- [ ] Record IDs: records imported after a PubMed import get "highest PMID + 1", which looks like a real PMID;
  use a prefix (e.g. `R1`) for records without their own identifier.

## P2: soon

- [ ] PRESS 2015 checklist for peer review of a search strategy (six elements, reviewer form + assistant prompt).
- [x] PRISMA-S search log per database (platform, coverage, search date, limits, filters, record count) in steps 4 and 8,
  filled from the imports and the scan; feeds PRISMA-S items 1, 3, 9, 10, 13 and 15 and the search appendix.
- [x] AI use statement in the report, built from every stored run.
- [x] PRISMA 2020 / PRISMA-ScR / PRISMA-S checklists filled from the project (step 8).
- [x] An importer for WHO ICTRP exports (XML, or CSV with broken rows reported); registrations linked across registers
  by their registration numbers (NCT, EudraCT/CTIS, ISRCTN…). CENTRAL (Cochrane Library) and ClinicalTrials.gov: done.
- [ ] Extraction instructions per review: "one value per field, the main result by a fixed rule; others in notes",
  and answer options instead of free text, to make runs more reproducible (seen in the 10 Nov reproducibility test:
  metrics 96% agreement, free text 68%).
- [ ] **Help with subscription papers:**
  - [ ] Library link per paper: a setting for the institution's proxy / OpenURL prefix, so "open via library"
        is one click (on or off campus).
  - [ ] **Local PDF folder in sync** (File System Access API, Chrome/Edge): choose the folder once, Sieve
        re-scans it and adds new PDFs automatically (matched by DOI/title inside the PDF). Fallback for
        Safari/Firefox: the existing "Add a folder…".
  - [x] **Sieve browser extension** (`extension/`, Chrome/Edge/Firefox): open access (Unpaywall) → library access
        link → publisher page in the user's own session; `citation_pdf_url`; one paper at a time with a pause; stops
        at logins and checks; from step 5 or standalone (toolbar → Downloads/sieve-pdfs). Tested in Chrome and Firefox
        against a stand-in publisher.
  - [x] Auto mode (quick scan) uses the extension for the papers without an open copy, with a Continue notice when
        a page needs a login: a narrow question runs from question to draft including subscription papers.
  - [ ] Live demo of auto mode on a new narrow question (needs an API key or a local model), with the extension and
        a university login.
  - [ ] Publish the extension: Chrome Web Store and addons.mozilla.org (signing), then link it from step 5.
  - [ ] Try the extension on real publishers with a university account (OUP, Wiley, Elsevier, Springer, IEEE, ACM).
- [ ] **Storage:** ask the browser for persistent storage (`navigator.storage.persist()`) so texts are not
  evicted; show how much is stored; licence-aware export (only texts with a licence that allows sharing go
  into a shared project file by default).
- [ ] OCR for scanned PDFs / PDFs with garbled font tables (one real paper had unreadable table text).
- [ ] Retraction check (Crossref / Retraction Watch data) in Verify.
- [ ] Publish the shared Sieve GPT (`gpt/README.md`) and set `SIEVE_GPT_URL`.

## P3: later

- [x] Prioritised (active learning) screening with the SAFE stopping procedure: tool 3 (`#/tools/screen`), standalone.
- [ ] Prioritised screening inside a project (step 6), using the project's records and the human decision layer.
- [ ] SYNERGY benchmark run with `tools/simulate-screening.mjs` (needs the user to accept the SYNERGY licence locally).
- [ ] Larger embeddings in the browser (e.g. bge-base / E5 via WebGPU) and an "estimate remaining relevant" (SAFE 2× rule).
- [ ] Record types (tool 2) in step 3 of a project, and an optional AI check for the unsure group (copy-paste prompt).
- [ ] Google Scholar (first 200), CINAHL and Scopus translations.
- [ ] Protocol export (PRISMA-P / registration format) and a frozen, dated protocol version.
- [ ] A ChatGPT / Claude app (MCP connector) so researchers can run the pipeline inside their subscription.

## Not yet tested with real services

- [ ] Real OpenAI / Claude API calls from the browser (model list and runs; only mocked so far).
- [ ] Ollama / LM Studio / mlx-lm / vLLM with a real model, from the local and the public site.
- [ ] The Colab notebook end to end.
- [ ] "Add a folder…" in step 5 with a real folder of downloaded PDFs (matching is unit-tested).
- [ ] The Excel form importer on other forms than the one it was built on.

## Done (16 Nov 2026)

- [x] Standalone review tools (`#/tools`): deduplication, record types (reviews aside), prioritised screening (ASReview
      models, SAFE), citation search (OpenAlex / Europe PMC), each with file in/out, step-by-step text and methods text
- [x] Deduplication compared with a librarian's EndNote deduplication of 16,546 records; supplement-DOI and
      same-abstract-two-meetings safeguards, CINAHL title suffix, rule F linked when specific; review list 463 → 152

## Done (10 Nov 2026)

- [x] Load from document (tickets, protocols, criteria flowcharts) with the copy-paste assistant
- [x] Database strategy translations (MEDLINE/Embase via Ovid, WoS, PsycInfo, ACM) with assistant review
- [x] Bramer deduplication, overlap and recall per database
- [x] Preprint check with published-version lookup
- [x] Full text: automatic open-access chain, download list, PDFs/folder matched by content
- [x] Extraction checks (verified quotes, completeness, agreement between runs) and evidence highlighting
- [x] Copy this page for ChatGPT on every step; Sieve GPT files
- [x] Model lists from the provider instead of hardcoded models
- [x] Methods & guidance page; reproducible example project with real example runs
- [x] Quick scan (question → plan → PubMed + Europe PMC → AI screening → OA texts → extraction → cited summary),
      continued as a scoping / systematic review in the same project
- [x] Inclusion/exclusion chart per criterion (screening, report, scan) next to the PRISMA diagram
- [x] A worked example under every step's one-line intro (from the workflow tour)
