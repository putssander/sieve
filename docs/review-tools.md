# Review tools: step by step

Five tools for the work between the database search and the full texts of the included studies. Open them at
https://sanderputs.com/sieve/#/tools (or `python -m sieve serve` → http://127.0.0.1:8765/#/tools).

Each tool works **on its own**: bring a file, follow the numbered steps on the page, take a file away. No Sieve
project and no AI key are needed, and records stay in your browser. The citation search sends DOIs and PMIDs to
OpenAlex and Europe PMC; embeddings through an API send titles and abstracts to that API.

| | Tool | In | Out |
|---|---|---|---|
| 1 | **Remove duplicates** | one export per database, or one EndNote export | RIS without duplicates + a log of every removed record |
| 2 | **Set reviews aside** | RIS / CSV | to screen · reviews · set aside (RIS) + type and reason per record (CSV) |
| 3 | **Prioritised screening** | RIS / CSV | decisions (CSV), relevant records (RIS), a CSV for ASReview, κ with a second reviewer |
| 4 | **Citation search** | seed papers (RIS or DOIs) + optionally your search results | new records (RIS) + all found with status (CSV) |
| 5 | **Full texts, together** | RIS / CSV, or DOIs / PMIDs / links | PDFs and texts named after the DOI, `manifest.csv` (zip), papers still missing (RIS) |

All formats per step, also inside a project: Sieve → **Integrations & formats** (`#/formats`).

Each tool can pass its result straight to the next one ("Continue: …"). Each page ends with a ready text "For
your methods section and PRISMA".

---

## 1. Remove duplicates

Method: Bramer et al., *J Med Libr Assoc* 2016;104:240-3, adapted; details in
[deduplication.md](deduplication.md).

1. **Export from every database as RIS.**
   * PubMed: *Save → PubMed format* (.nbib) or RIS.
   * Ovid (MEDLINE, Embase, PsycInfo): *Export → RIS*.
   * Web of Science: *Export → RIS*.
   * CINAHL / EBSCO: *Export → RIS*.
   * Already combined in EndNote? *File → Export → RefMan (RIS)*. The database of each record is read from the file.
2. **Add the files**, the most complete database first (usually PubMed/MEDLINE): when two records are the same,
   the first one added is kept. Sieve asks which database each file is from.
3. **Read the result:** records added, duplicates removed per rule, unique records, overlap per database.
   * Trial registrations, errata and preprints are not duplicates. Remove them with tool 2 so PRISMA reports
     them as "removed for other reasons".
   * Pairs that share a DOI but have different titles and authors are kept apart automatically. These are
     conference abstracts that share a supplement's DOI.
4. **Check the pairs Sieve is unsure about.** For each one, choose *Same paper* or *Different*. The reason tells
   you what to look at.
   * A conference abstract and the later article are different records.
   * So are a preprint and its journal version.
5. **Download** the RIS without duplicates and the log (CSV: removed record, kept record, rule, automatic or
   decided by you). Or *Continue: set reviews aside*.

## 2. Set reviews aside

1. **Add the file** from tool 1 (or any RIS / CSV). Keep the database's document type in the export (WoS/Embase
   "Review"); Sieve uses it.
2. **See what was found:** articles, reviews, conference abstracts, preprints, errata, trial registrations. Tick
   what your protocol sets aside before screening. Reviews go to their own file.
3. **Decide the unsure records.** They are grouped by reason, for example:
   * the database says review but the abstract doesn't;
   * the title says "medication review".

   Open a group, read the examples, then click *All are reviews* or *None are reviews*, and correct single
   records if needed.
   * Review = any literature review: systematic, scoping, narrative, meta-analysis, a survey of methods.
   * Not a review = a primary study, including medication reviews, chart reviews and questionnaire surveys.
4. **Download** *To screen*, *Reviews* and *Set aside* (RIS), and the CSV with every record's type and reason.
   Or continue to tool 3, with the screening file or with the reviews.

Why not filter on "review" in the title: in one real dataset of 11,058 records, that filter sent 46 primary
studies (several of them on topic) to the one-reviewer stream, and missed about 900 reviews.

## 3. Prioritised screening

Method: active learning as in ASReview, stopping with SAFE; details in
[prioritised-screening.md](prioritised-screening.md).

1. **Add the records** (from tool 2, a RIS from EndNote, or a CSV with title and abstract). Enter your initials.
   With two reviewers, each does this in their own browser with the same file.
2. **Choose the model.**
   * *ELAS u4* (recommended; the ASReview 2 default).
   * *Light* (TF-IDF + Naive Bayes; the ASReview 1 default).
   * *Embeddings*: computed once, in the browser, with a local server or with the OpenAI API.

   If your protocol names a model, choose that one.
3. **Prior knowledge.**
   * Search for the relevant papers you already know and mark them *Relevant* (e.g. 5).
   * Click *Show 10 random records* and mark irrelevant ones *Irrelevant* (e.g. 5).

   The model starts as soon as there is one of each.
4. **Screen.** Read the title and abstract and press **R** (relevant) or **I** (irrelevant); **U** undoes. The
   panel shows:
   * how much you screened;
   * the number of irrelevant records in a row;
   * the SAFE checks: at least 10% screened, N irrelevant in a row, key papers found.

   When they are all met, the tool says so.
5. **Phase 2.** Choose a different model and click *Start phase 2*. It re-orders the remaining records using
   all your decisions. Continue until its stopping rule (e.g. 400 irrelevant in a row). You can change the
   numbers and list key papers that must be found.
6. **Download and compare.**
   * *Decisions (CSV)* and *Relevant records (RIS)*.
   * *For ASReview*: a labelled CSV that ASReview LAB imports.
   * *Compare with a second reviewer*: add their Decisions CSV to see the agreement, κ and every disagreement,
     to discuss (a third reviewer decides).
   * *Citation search with the relevant records →* sends them to tool 4.
7. **Optional: test which model works best on your data.** Give the papers you know are relevant (the ones you
   marked Relevant, a RIS/CSV of your included papers, or DOIs), choose the models and the number of runs, and
   click *Start the test*. Sieve replays the screening with each model and shows how many records each needed to
   find 95% and all of the known relevant papers, and what your stopping rules would have found. It runs in the
   background; about 5–10 seconds per run for 10,000 records.

## 4. Citation search

As Citationchaser (Haddaway et al., *Res Synth Methods* 2022;13:533-545), with OpenAlex instead of Lens.org.

1. **Add the seed papers:** your included studies and the relevant reviews. Use a RIS file or paste DOIs and PMIDs,
   one per line. Seeds need a DOI or PMID.
2. **Optional: add your search results** (tool 1's file). Records you already have are then marked and left out.
3. **Search:**
   * Choose backward (their references), forward (papers citing them) or both. Optionally add Europe PMC.
   * Without a key, OpenAlex gives each computer a small free daily amount, enough for about 100–300 seeds. A
     free OpenAlex key raises it.
4. **Download** the new records (RIS) and the CSV with every record found and its status. Or click *Screen the
   new records →* to screen them in tool 3, e.g. by one reviewer until 50 irrelevant in a row and 10%.

The page gives the numbers for the PRISMA box "Identification of studies via other methods: citation
searching". Seeds not found in OpenAlex are listed: check those by hand.

---

## 5. Full texts, together

For the papers no program may download for you: free to read on the publisher's site behind a "Just a moment" check,
or behind your library login. Needs the [Sieve browser extension](browser-extension.md).

1. **Add the papers:** a RIS or CSV file, or paste DOIs, PMIDs or links. From a project: step 5 → *Get them together
   with the extension →* hands over the papers still missing, and what you get goes straight into the project.
   Or as a link, so another tool or a colleague can prepare the list: `#/tools/fulltexts?ids=DOI,PMID,URL,…` opens
   the page with those papers loaded (*Copy a link to this list* makes one). Add `&project=<project id>` to take
   those records of a project in this browser, so what you get goes straight into that project.
2. **Check the extension:** installed, allowed to open article pages, your library's access link (optional), and
   whether a copy of each PDF also goes to `Downloads/sieve-pdfs`.
3. **Start.** The extension opens one paper at a time in a tab, an open-access copy first. When a site asks you to
   log in or to confirm you are human, the page says **Your turn**, on which site, and how long it waits (15 minutes).
   You do it in that tab; the extension sees the article appear, takes the PDF, and brings you back to the page.
   Each PDF is read and checked against the paper (DOI or title) before it is kept. *Skip this paper*, *Try again*,
   *Open ↗* and *Add PDF…* are there for each paper.
4. **Take the results away:** a zip with `pdfs/`, `texts/` (both named after the DOI) and `manifest.csv` (DOI, PMID,
   status, where it came from, pages, characters, file names), and a RIS of the papers still missing, for
   interlibrary loan or the authors.

The extension never tries to get around a login or check: you do those; it does the clicking and the bookkeeping.
