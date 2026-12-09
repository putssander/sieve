# Full-route reproduction: Langford BJ, So M, Raybardhan S, Leung V, Westwood D, MacFadden DR, Soucy JR, Daneman N (2020). Bacterial co-infection and secondary infection in patients with COVID-19: a living rapid review and meta-analysis. Clin Microbiol Infect 26(12):1622-1629.

Sieve's full route (broad search → AI title/abstract screening → open full texts → AI full-text screening) against the
review's own eligibility criteria, gemma4-12b (local server, 8192-token context), run 2026-12-07.
**Unverified: no person has checked the AI's decisions.**

| | |
|---|---|
| Search | PubMed, 5587 records (screened: the review's studies + 100 others, a trial run) · published from 2019-01-01 and in each database by 2020-04-16 (the search date) |
| Kept at title/abstract | 83 |
| Open full texts | 37 of 83 |
| Included at full text | 10 |
| Run | 160 AI calls (15 with the full text shortened to fit the context) · 234,791 input · 55,379 output tokens · $0.00 |

## The review's included studies (24 with a PMID)

| Stage | |
|---|---|
| In the search | 23/24 |
| Kept at title/abstract | 23/24 |
| Open full text | 12/24 |
| Included at full text | 7/24 (Include or Unclear: 10/24) |

| Study | In search | Title/abstract | Full text | Full-text decision | Criteria judged not met |
|---|---|---|---|---|---|
| Arentz M 2020 (PMID 32191259) | yes | Unclear | no | – |  |
| Barrasa H 2020 (PMID 32278670) | yes | Include | yes | Include |  |
| Bhatraju PK 2020 (PMID 32227758) | yes | Unclear | yes | Include |  |
| Cai Q 2020 (PMID 32239761) | yes | Unclear | no | – |  |
| Chen N 2020 (PMID 32007143) | yes | Unclear | yes | Unclear |  |
| Chen T 2020 (PMID 32279081) | yes | Unclear | no | – |  |
| Feng Y 2020 (PMID 32275452) | yes | Unclear | yes | Include |  |
| Lian J 2020 (PMID 32211844) | yes | Unclear | no | – |  |
| Ling L 2020 (PMID 32248675) | yes | Unclear | yes | Include |  |
| Liu W 2020 (PMID 32118640) | yes | Unclear | yes | Include |  |
| Liu Y 2020 (PMID 32048163) | yes | Unclear | yes | Exclude | bacterial_infection: “No direct quote available in provided source material.” |
| Mo P 2020 (PMID 32173725) | yes | Unclear | no | – |  |
| Pongpirul WA 2020 (PMID 32267826) | yes | Unclear | yes | Exclude | design: “admitted 11 patients with laboratory-confirmed COVID-19” |
| Tan YP 2020 (PMID 32302953) | no | – | no | – |  |
| Wang L 2020 (PMID 32240670) | yes | Include | yes | Include |  |
| Wang Z 2020 (PMID 32176772) | yes | Unclear | no | – |  |
| Wu C 2020 (PMID 32167524) | yes | Unclear | no | – |  |
| Wu J 2020 (PMID 32220033) | yes | Unclear | no | – |  |
| Wu J 2020 (PMID 32109279) | yes | Unclear | no | – |  |
| Xia W 2020 (PMID 32134205) | yes | Include | no | – |  |
| Yang X 2020 (PMID 32105632) | yes | Unclear | yes | Include |  |
| Young BE 2020 (PMID 32125362) | yes | Unclear | no | – |  |
| Zheng F 2020 (PMID 32207032) | yes | Unclear | yes | Unclear |  |
| Zhou F 2020 (PMID 32171076) | yes | Unclear | yes | Unclear |  |

## Included by the AI but not by the review: candidates for a person to check

These meet the review's criteria according to the AI. Each is either an AI error or a study the review missed.

| PMID | Title | AI's evidence |
|---|---|---|
| 34192044 | Clinical characteristics associated with COVID-19 severity in California. | The study includes a cohort of 54 patients with confirmed COVID-19 (RT-PCR) and explicitly reports the number of patients with bacterial co-infection (1 patient, 1.9%). |
| 32294485 | Risk factors for severity and mortality in adult COVID-19 inpatients in Wuhan. | The study is an ambispective cohort study of 548 patients with COVID-19. It reports 'bacteremia (7.7%)' as a complication during the follow-up period. |
| 32294342 | Death from Covid-19 of 23 Health Care Workers in China. | The study describes 23 health care workers with Covid-19 (population/design). It explicitly states that complications included 'bacteremia' (bacterial_infection). |

## Protocol

Criteria (from the review's eligibility): **Laboratory-confirmed COVID-19**: Humans of any age with laboratory-confirmed SARS-CoV-2 infection, in any healthcare setting (hospital, community, long-term care). · **Original clinical study of more than 10 patients**: Randomised controlled trial, cohort study or case series with more than 10 patients with COVID-19. Not: reviews, editorials, commentaries, correspondence without original patient data, single case reports, or laboratory, imaging-method, modelling or genomic studies without patient-level clinical data. · **Reports acute bacterial infection**: Reports the number or proportion of COVID-19 patients with acute bacterial infection: co-infection at presentation or secondary infection during the illness or hospital stay, detected in respiratory tract or blood culture samples. Not: only chronic co-infections (e.g. tuberculosis), only viral or fungal pathogens, or bacteria only from other sample types. · **English language**: Published in English.

Title/abstract rule: Title/abstract stage. In these studies bacterial infection is usually reported only in the full text (tables of complications, laboratory findings or treatments), not in the abstract. If the abstract describes original clinical data on more than 10 COVID-19 patients but does not mention bacterial infection, judge bacterial_infection Unclear, not No. Judge it No only when the study clearly cannot report patient-level infection data. If the number of patients is not given, judge design Unclear.

Full-text rule: Full-text stage. Look in the results, tables (complications, laboratory findings, microbiology, treatment) and supplementary text for patients with bacterial co-infection or secondary bacterial infection, including bacterial pneumonia, bacteraemia or positive respiratory/blood cultures. 'Secondary infection' without saying it was bacterial, or antibiotic use alone, does not meet bacterial_infection: judge it Unclear and quote the passage. A count of 0 patients with bacterial infection that the study reports still meets the criterion.

Deviations from the review: 
* Databases: PubMed only (the review also searched OVID Epub and EMBASE, which are not open).
* Search: the population terms only (the review's strategy is in its appendix); this is broader than needed, so it can only find more, not fewer, of the review's studies.
* The rule for 'secondary infection' without a stated bacterial cause is ours: the review does not say how it handled it.

Files: `docs/reproduction/runs/rapid-classic/full-nuc-trial/` (records and full texts local only; tiab.jsonl and ft.jsonl hold every AI answer).
