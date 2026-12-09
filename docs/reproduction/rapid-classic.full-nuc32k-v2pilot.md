# Full-route reproduction: Langford BJ, So M, Raybardhan S, Leung V, Westwood D, MacFadden DR, Soucy JR, Daneman N (2020). Bacterial co-infection and secondary infection in patients with COVID-19: a living rapid review and meta-analysis. Clin Microbiol Infect 26(12):1622-1629.

Sieve's full route (broad search → AI title/abstract screening → open full texts → AI full-text screening) against the
review's own eligibility criteria, gemma4-12b (local server, 32768-token context), run 2026-12-08.
**Unverified: no person has checked the AI's decisions.**

| | |
|---|---|
| Search | PubMed, 5043 records (screened: the review's studies + 60 others, a trial run) · published from 2019-01-01 and in each database by 2020-04-16 (the search date) |
| Kept at title/abstract | 65 |
| Open full texts | 32 of 65 |
| Included at full text | 13 (+ 1 unclear, for a person) |
| Run | 32 AI calls · 217,039 input · 11,051 output tokens · $0.00 |

## The review's included studies (24 with a PMID)

| Stage | |
|---|---|
| In the search | 23/24 |
| Kept at title/abstract | 22/24 |
| Open full text | 17/24 |
| Included at full text | 13/24 (Include or Unclear: 15/24) |

| Study | In search | Title/abstract | Full text | Full-text decision | Criteria judged not met |
|---|---|---|---|---|---|
| Arentz M 2020 (PMID 32191259) | yes | Unclear | no | – |  |
| Barrasa H 2020 (PMID 32278670) | yes | Include | yes | Include |  |
| Bhatraju PK 2020 (PMID 32227758) | yes | Unclear | yes | Include |  |
| Cai Q 2020 (PMID 32239761) | yes | Unclear | yes | Unclear |  |
| Chen N 2020 (PMID 32007143) | yes | Unclear | yes | Include |  |
| Chen T 2020 (PMID 32279081) | yes | Unclear | yes | Exclude | bacterial_infection: “identification of other respiratory pathogens, such as influenza A virus (H1N1, H3N2, and H7N9), influenza B virus, parainfluenza virus, respiratory syncytial virus, and adenovirus.” |
| Feng Y 2020 (PMID 32275452) | yes | Unclear | yes | Include |  |
| Lian J 2020 (PMID 32211844) | yes | Unclear | yes | Exclude | bacterial_infection: “No direct quote available in provided source material.” |
| Ling L 2020 (PMID 32248675) | yes | Exclude | no | – | design: “To report the first eight cases of critically ill patients with coronavirus disease 2019 (COVID-19)” |
| Liu W 2020 (PMID 32118640) | yes | Unclear | yes | Include |  |
| Liu Y 2020 (PMID 32048163) | yes | Unclear | yes | Include |  |
| Mo P 2020 (PMID 32173725) | yes | Unclear | yes | Include |  |
| Pongpirul WA 2020 (PMID 32267826) | yes | Unclear | yes | Include |  |
| Tan YP 2020 (PMID 32302953) | no | – | no | – |  |
| Wang L 2020 (PMID 32240670) | yes | Include | yes | Include |  |
| Wang Z 2020 (PMID 32176772) | yes | Unclear | yes | Include |  |
| Wu C 2020 (PMID 32167524) | yes | Unclear | no | – |  |
| Wu J 2020 (PMID 32220033) | yes | Unclear | no | – |  |
| Wu J 2020 (PMID 32109279) | yes | Unclear | yes | Include |  |
| Xia W 2020 (PMID 32134205) | yes | Include | no | – |  |
| Yang X 2020 (PMID 32105632) | yes | Unclear | yes | Include |  |
| Young BE 2020 (PMID 32125362) | yes | Unclear | no | – |  |
| Zheng F 2020 (PMID 32207032) | yes | Unclear | yes | Include |  |
| Zhou F 2020 (PMID 32171076) | yes | Unclear | yes | Unclear |  |

## Included by the AI but not by the review: candidates for a person to check

These meet the review's criteria according to the AI. Each is either an AI error or a study the review missed.

| PMID | Title | AI's evidence |
|---|---|---|
| – | none | |

## Protocol

Criteria (from the review's eligibility): **Laboratory-confirmed COVID-19**: Humans of any age with laboratory-confirmed SARS-CoV-2 infection, in any healthcare setting (hospital, community, long-term care). · **Original clinical study of 11 or more patients**: Randomised controlled trial, cohort study or case series with 11 or more patients with COVID-19 (10 or fewer: not eligible). Not: reviews, editorials, commentaries, correspondence without original patient data, single case reports, or laboratory, imaging-method, modelling or genomic studies without patient-level clinical data. · **Reports how many patients had acute bacterial infection (including none)**: Reports how many COVID-19 patients had acute bacterial infection (a number or proportion; a reported count of 0 also meets this): co-infection at presentation or secondary infection during the illness or hospital stay, with bacteria detected in a respiratory tract sample (by culture, PCR or another test) or in a blood culture. Not: only chronic co-infections (e.g. tuberculosis), only viral or fungal pathogens, or bacteria only from other sample types (e.g. urine). · **English language**: Published in English.

Title/abstract rule: Title/abstract stage. In these studies bacterial infection is usually reported only in the full text (tables of complications, laboratory findings or treatments), not in the abstract. If the abstract describes original clinical data on more than 10 COVID-19 patients but does not mention bacterial infection, judge bacterial_infection Unclear, not No. Judge it No only when the study clearly cannot report patient-level infection data. If the number of patients is not given, judge design Unclear.

Full-text rule: Full-text stage. Look in the results, tables (complications, laboratory findings, microbiology, co-infection, treatment) and supplementary text for patients with bacterial co-infection or secondary bacterial infection, including bacterial pneumonia, bacteraemia or positive respiratory/blood cultures. A 'secondary infection' or 'co-infection' that the paper defines or reports by positive respiratory or blood cultures, bacteraemia or bacterial pathogens meets bacterial_infection. A 'secondary infection' without any indication that it was bacterial or culture-confirmed, or antibiotic use alone, does not: judge it Unclear and quote the passage. A count of 0 patients with bacterial infection that the study reports still meets the criterion.

Deviations from the review: 
* Databases: PubMed only (the review also searched OVID Epub and EMBASE, which are not open).
* Search: the population terms only (the review's strategy is in its appendix); this is broader than needed, so it can only find more, not fewer, of the review's studies.
* The rule for 'secondary infection' without a stated bacterial cause is ours: the review does not say how it handled it.

Calibration of the criteria wording on a pilot sample: 
* Pilot on the review's 23 PubMed-indexed studies plus 100 other records (2026-12-07), as Cochrane recommends piloting criteria before screening:
* design: 'more than 10 patients' reworded as '11 or more patients (10 or fewer: not eligible)', the same rule; gemma4-12b judged 11 as not more than 10 twice.
* full-text rule: a secondary infection defined by positive respiratory or blood cultures counts as bacterial (Zhou F 2020 defines it so and the review included it; our first wording sent it to Unclear).
* bacterial_infection: 'detected in respiratory tract or blood culture samples' reworded as 'in a respiratory tract sample (by culture, PCR or another test) or in a blood culture', the review's own distinction (it excluded only bacteria 'not from a respiratory tract or blood culture sample'); gpt-6.2-sol read the first wording as cultures only and excluded Pongpirul 2020, whose bacteria were found by respiratory PCR.
* bacterial_infection (2026-12-08, approved by the study lead): label 'Reports acute bacterial infection' reworded as 'Reports how many patients had acute bacterial infection (including none)', and the description now says a reported count of 0 also meets it. In the full-nuc32k run gemma4-12b excluded Lian 2020 and Zhou F 2020 on this criterion with 'No direct quote available': it looked for a positive finding instead of a reported number. Full-text stage rerun with the same model, records, title/abstract decisions and texts (run full-nuc32k-v2).

Files: `docs/reproduction/runs/rapid-classic/full-nuc32k-v2pilot/` (records and full texts local only; tiab.jsonl and ft.jsonl hold every AI answer).
