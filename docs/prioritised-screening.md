# Prioritised screening (active learning) in Sieve

Tool 3 of the [review tools](review-tools.md) (`#/tools/screen`). Code: `site/js/prioritise.js` (models,
stopping, simulation), `site/js/prioritise-worker.js` (retraining in the background), `site/js/embeddings.js`.
Tests: `tests/prioritise.test.mjs`. Simulations: `tools/simulate-screening.mjs`.

## What it does

The reviewer screens titles and abstracts one record at a time. After every decision, a model is trained on all
decisions so far and the remaining records are re-ordered: the most likely relevant first ("maximum" query).
The person decides on every record shown; the model only chooses the order. Screening stops on a documented
rule, not when the list ends. This is the approach of ASReview LAB (van de Schoot et al., *Nat Mach Intell*
2021;3:125-133), and Sieve uses the same models and settings, so a protocol written for ASReview can be
followed in Sieve and vice versa. The "For ASReview" export is a CSV with labels that ASReview imports.

## Models

| Sieve name | Features | Classifier | Balancing | Source |
|---|---|---|---|---|
| `asreview1`: light model, ASReview 1.x default | TF-IDF, unigrams, English stop words | Multinomial Naive Bayes, α = 3.822 | dynamic resampling "double" (a 2.155, α 0.94, b 0.789, β 1) | asreview v1.6.6 source |
| `elas_u4`: ASReview 2.x default (ELAS u4) | TF-IDF, 1–2-grams, sublinear tf, max_df 0.95, no stop words | linear SVM, squared hinge, C = 0.11 | class weights, ratio 9.8 | asreview v2.0 `models.py` |
| `embed_svm`: semantic, as ELAS h3 | sentence embeddings (normalised) | linear SVM, C = 0.067 | class weights, ratio 9.724 | asreview v2.0 / asreview-dory |
| `elas_u5`: ASReview 3.x default (ELAS u5) | TF-IDF, 1–2-grams, sublinear tf, max_df 1.0 | linear SVM, C = 0.024, max_iter 5000 | class weights, ratio 9.242 | asreview `models.py` (main, Dec 2026) |
| `elas_h4`: heavy | embeddings (mxbai-embed-large in ASReview), normalised | linear SVM, C = 0.0406 | class weights, ratio 9.709 | asreview `models.py` |
| `elas_h5`: heavy, hybrid (ASReview 3.1) | TF-IDF (1–2-grams, sublinear, max_df 0.962) next to 0.747 × the unit embedding | linear SVM, C = 0.0129 | class weights, ratio 4.578 | asreview `models.py`; asreview-dory `hybrid.py` (FeatureUnion with transformer weights) |
| `elas_l3`: multilingual | embeddings (multilingual-e5-large in ASReview; e5-small in the browser) | linear SVM, C = 0.041 | class weights, ratio 9.748 | asreview `models.py` |

ELAS models first appeared in ASReview LAB 2.0 (May 2025); version 1.x has none of them. ASReview 3.0 (March
2026) made ELAS u5 the default (the same design but with max_df 1.0, C = 0.024, ratio 9.242). Sieve offers both: `elas_u5` as in ASReview 3.x,
and `elas_u4` because existing protocols name it.

**Checked against scikit-learn.** On 3,000 real records with 297 labels, Sieve's TF-IDF vocabulary (35,864 and
411,504 features) and the Naive Bayes and SVM scores are identical to scikit-learn's `TfidfVectorizer`,
`MultinomialNB` and `LinearSVC`, which ASReview uses: correlation 1.000000, largest difference < 0.0001, the
same top 200. `tests/prioritise.test.mjs` keeps the reference values.

**Checked against ASReview 3.1 itself (2026-12-08).** ASReview LAB 3.1's own model classes (`get_ai_config`,
`ActiveLearningCycle`, its SVM and balancer) and Sieve were given the 5,043 records of the Langford reproduction, the
same 312 labels (12 relevant) and, for ELAS h5, the same embeddings. ELAS u4, u5 and h5 agree: the same number of
features, correlation 1.000000, largest score difference ≤ 2.4 × 10⁻⁵, the same first 200 records in the same order.
A small synthetic version is a unit test (`tests/fixtures/asreview31-scores.json`, made with
`tools/asreview-reference.py`). Not compared: ELAS h4 and l3 with their real embedding models (mxbai-embed-large,
multilingual-e5-large); their classifier and balancer are the ones checked here.

Embeddings can come from three routes:
* **In the browser:** all-MiniLM-L6-v2 via transformers.js 3.8.1. No key; the model downloads once (about 25 MB).
* **A local server:** Ollama or LM Studio, e.g. `mxbai-embed-large`, the model of ELAS h3.
* **The OpenAI API:** text-embedding-3-small. Titles and abstracts are sent to OpenAI.

Retraining runs in a Web Worker. On 9,670 records, building the TF-IDF features takes about 1 s for the light
model and 3–4 s for ELAS u4; each retraining and re-ranking takes 35–120 ms.

## Stopping: the SAFE procedure

Boetje J, van de Schoot R. The SAFE procedure: a practical stopping heuristic for active learning-based
screening in systematic reviews and meta-analyses. *Syst Rev* 2024;13:81. doi:10.1186/s13643-024-02502-7.

* **Phase 1, Screen:** a small random training set (e.g. 1%).
* **Phase 2, Apply** active learning with a light model. Stop when **all** of these hold:
  * all key papers have been found;
  * at least twice the estimated number of relevant records has been screened;
  * at least 10% of the records have been screened;
  * the last e.g. 50 records were all irrelevant.
* **Phase 3, Find more:** a different model re-orders the rest; stop after e.g. 50 consecutive irrelevant records.
* **Phase 4, Evaluate:** an independent screener checks the highest-ranked excluded records; then citation
  searching.

The tool shows the conditions of the current phase as a checklist and announces when they are met. The numbers
are settings: 50 and 10% for phase 1, 400 for phase 2 by default, as in a library-recommended protocol. Key
papers are optional, as DOIs or titles. "Start phase 2" switches to another model, which is trained on all
decisions so far and re-orders the rest; the run counter restarts. A protocol that starts from prior knowledge
(e.g. 5 relevant + 5 random irrelevant records) instead of a random training set follows an *adapted* SAFE
procedure, and should say so.

## Two reviewers

With active learning, two reviewers see the records in different orders and stop at different points. Each
works in their own browser on the same file. "Compare with a second reviewer" reads the other reviewer's
decisions CSV and reports:
* agreement and Cohen's κ over the records both screened;
* every disagreement;
* the records the other reviewer marked relevant that you did not screen.

The protocol should say how records screened by only one reviewer are handled; usually, any record either
reviewer marks relevant goes on to full text.

## How well it works

### Published benchmark

* van de Schoot et al., *Patterns* 2025, doi:10.1016/j.patter.2025.101318: 24 SYNERGY reviews × 10 prior sets.
  Mean "loss" (area above the recall curve; lower is better):
  * v1 NB + TF-IDF: 0.0821
  * ELAS u4: 0.0623, a 24% decrease
  * mxbai + SVM: 0.0610
  * E5 + SVM: 0.0640

  So embeddings add little over a tuned TF-IDF + SVM.
* Teijema et al., *Int J Data Sci Anal* 2025, doi:10.1007/s41060-025-00777-0: 92 models on 26 datasets. No model
  is best everywhere; simple models do relatively well early in screening.
* Ferdinands et al., *Syst Rev* 2023, doi:10.1186/s13643-023-02257-7: NB + TF-IDF was best overall among the v1
  models; WSS@95 ranged from 64% to 92%.

### A real review (pharmacy informatics, 11,058 records after deduplication)

This review is about AI methods for detecting drug interactions and adverse drug events in clinical data. Its
records came from Embase, MEDLINE, Web of Science and CINAHL. The 52 papers already included in an earlier
phase served as the relevant records. Each run started as the protocol does (5 relevant + 5 random
irrelevant); there were 10 runs with different starts.

| Model | Records to find 95% | to find 100% | Found at 10% screened | Phase 1 (50 in a row + 10%) then ELAS u4 until 400 in a row |
|---|---|---|---|---|
| Light (NB + TF-IDF) | 1,111 ± 62 | 1,932 ± 294 | 95.5% | 1,865 records, 100% |
| ELAS u4 | **516 ± 39** | **1,255 ± 250** | **98.1%** | 1,719 records, 100% |
| MiniLM embeddings + SVM | 582 ± 13 | 2,307 ± 572 | 98.1% | 1,506 records, 98% |
| mxbai embeddings + SVM (as ELAS h3) | 612 ± 25 | 1,235 ± 98 | 98.1% | 1,522 records, 100% |

* ELAS u4 needed **54% fewer records** than the light model to find 95% of the known relevant papers. That is in
  line with the benchmark.
* The small embedding model was as fast early on, but slow on the last, atypical paper. The large one (mxbai) was
  slower to 95% but as fast to 100%, and as phase 1 before ELAS u4 it ended the whole protocol earliest
  (1,522 records): two different models complement each other. That paper describes an
  NLP-on-EHR study in clinical terms.
* The real number of relevant records is unknown, so these numbers compare models; they are not the expected
  workload.

### Run it on your own labelled data

In the browser: tool 3, step 7 *Test which model works best on your data* (known relevant papers from your
decisions, a file or DOIs; 3, 5 or 10 runs; in a background worker, about 5–10 s per run for 10,000 records).
The same comparison on the command line, e.g. for many datasets:

```bash
# records.jsonl: {"title": ..., "abstract": ..., "label": 1|0} per line
node tools/simulate-screening.mjs records.jsonl --models asreview1,elas_u4 --seeds 10 --priors 5,5 --safe 50,10,400
# with embeddings computed elsewhere (raw float32, one row per record, same order):
node tools/simulate-screening.mjs records.jsonl --models elas_u4,embed_svm --embeddings minilm=emb.f32
```

For each model it prints:
* records to find 95% and 100%;
* WSS@95;
* recall after 10% screened;
* a replay of the protocol's stopping rules with the recall reached.

Public labelled benchmark sets are in SYNERGY (van de Schoot et al. 2023; `pip install synergy-dataset`,
`synergy get`). Its licence lets you rebuild abstracts locally for machine learning but not republish them, so
they are not in this repository.

## Limits

* The model orders records; it cannot judge them. Stopping early always risks missing atypical relevant
  records. That is why SAFE adds a second model, a quality check and citation searching.
* Simulations with "known relevant" sets overestimate recall when the known set is not representative.
* Embedding models in the browser are small; the larger ones (mxbai, E5) need a local server or an API.
