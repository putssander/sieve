# Reproduction: Langford BJ, So M, Raybardhan S, Leung V, Westwood D, MacFadden DR, Soucy JR, Daneman N (2020). Bacterial co-infection and secondary infection in patients with COVID-19: a living rapid review and meta-analysis. Clin Microbiol Infect 26(12):1622-1629.

Sieve quick scan with auto mode, gpt-6.1-terra (OpenAI API), run 2026-12-07. **Unverified pilot data: no person has checked the AI's decisions.**

| | |
|---|---|
| Review | rapid, classic · https://doi.org/10.1016/j.cmi.2020.07.016 |
| Question typed on the home page | What proportion of patients with laboratory-confirmed COVID-19 have a bacterial co-infection at presentation or a secondary bacterial infection (respiratory or bloodstream) during their illness? |
| Purpose · type | answer · rapid |
| Search period (the review's) | 2019-01-01 to 2020-04-16 |
| Records screened | 150 (PubMed 100 of 235, Europe PMC 50 of 668) |
| Kept after AI screening | 46 |
| Run | 26.9 min · 246 AI calls · 496,222 input (0 cached) · 137,588 output tokens · $1.18 |
| Finished | yes |

## The review's included studies

| Stage | Of 24 included in the review |
|---|---|
| Found by the search | 2/24 (8%) |
| Kept by AI screening | 2/24 (8%) |
| Open-access full text | 2/24 (8%) |
| Cited in the scan's answer | 1/24 (4%) |

| Study | Found | AI screening | Full text | Cited | Why missed |
|---|---|---|---|---|---|
| Arentz M 2020 (PMID 32191259) | no | – | – | – | outside the search period in PubMed |
| Barrasa H 2020 (PMID 32278670) | yes | Unclear: failed relevant_bacterial_infec, proportion_data_availabl | yes | – |  |
| Bhatraju PK 2020 (PMID 32227758) | no | – | – | – | not matched by the PubMed query |
| Cai Q 2020 (PMID 32239761) | no | – | – | – | outside the search period in PubMed |
| Chen N 2020 (PMID 32007143) | no | – | – | – | not matched by the PubMed query |
| Chen T 2020 (PMID 32279081) | no | – | – | – | outside the search period in PubMed |
| Feng Y 2020 (PMID 32275452) | no | – | – | – | outside the search period in PubMed |
| Lian J 2020 (PMID 32211844) | no | – | – | – | outside the search period in PubMed |
| Ling L 2020 (PMID 32248675) | no | – | – | – | matched the PubMed query but ranked below the first 100 records |
| Liu W 2020 (PMID 32118640) | no | – | – | – | outside the search period in PubMed |
| Liu Y 2020 (PMID 32048163) | no | – | – | – | not matched by the PubMed query |
| Mo P 2020 (PMID 32173725) | no | – | – | – | outside the search period in PubMed |
| Pongpirul WA 2020 (PMID 32267826) | no | – | – | – | outside the search period in PubMed |
| Tan YP 2020 (PMID 32302953) | no | – | – | – | not matched by the PubMed query |
| Wang L 2020 (PMID 32240670) | yes | Unclear: failed confirmed_covid_19_popul | yes | yes |  |
| Wang Z 2020 (PMID 32176772) | no | – | – | – | outside the search period in PubMed |
| Wu C 2020 (PMID 32167524) | no | – | – | – | outside the search period in PubMed |
| Wu J 2020 (PMID 32220033) | no | – | – | – | outside the search period in PubMed |
| Wu J 2020 (PMID 32109279) | no | – | – | – | outside the search period in PubMed |
| Xia W 2020 (PMID 32134205) | no | – | – | – | matched the PubMed query but ranked below the first 100 records |
| Yang X 2020 (PMID 32105632) | no | – | – | – | not matched by the PubMed query |
| Young BE 2020 (PMID 32125362) | no | – | – | – | outside the search period in PubMed |
| Zheng F 2020 (PMID 32207032) | no | – | – | – | not matched by the PubMed query |
| Zhou F 2020 (PMID 32171076) | no | – | – | – | not matched by the PubMed query |

## Conclusions side by side

**Review** (Abstract, Implications): Bacterial co-infection is relatively infrequent in hospitalized patients with COVID-19. The majority of these patients may not require empirical antibacterial treatment.

**Sieve scan**: The few informative studies were heterogeneous, so they do not provide a reliable single proportion. In one hospital cohort, approximately 4/147 patients (2.7%) had bacterial respiratory infection detected within 48 hours and approximately 8/147 (5.4%) had late detection; these inferred counts do not establish when infection was acquired [33335724]. Another hospital study reported secondary bacterial infection in 43/340 patients (12.46% reported; 12.65% calculated), but timing and testing coverage were not reported [33391970].

Agreement (to be judged by a person): ☐ agrees ☐ partly ☐ disagrees ☐ cannot tell

## Search

PubMed: `(("COVID-19"[tiab] OR "SARS-CoV-2"[tiab] OR "2019-nCoV"[tiab] OR "coronavirus disease 2019"[tiab] OR COVID-19[Mesh] OR SARS-CoV-2[Mesh]) AND ("bacterial infection*"[tiab] OR "bacterial pneumonia"[tiab] OR coinfect*[tiab] OR co-infect*[tiab] OR superinfect*[tiab] OR "secondary infection*"[tiab] OR bacteremia[tiab] OR bacteraemia[tiab] OR "bloodstream infection*"[tiab] OR Bacterial Infections[Mesh])) AND ("2019/01/01"[dp] : "2020/04/16"[dp])`

Europe PMC: `((TITLE_ABS:"COVID-19" OR TITLE_ABS:"SARS-CoV-2" OR TITLE_ABS:"2019-nCoV" OR TITLE_ABS:"coronavirus disease 2019" OR (MESH:"COVID-19" OR TITLE_ABS:"COVID-19") OR (MESH:"SARS-CoV-2" OR TITLE_ABS:"SARS-CoV-2")) AND (TITLE_ABS:"bacterial infection*" OR TITLE_ABS:"bacterial pneumonia" OR TITLE_ABS:coinfect* OR TITLE_ABS:"co infect*" OR TITLE_ABS:superinfect* OR TITLE_ABS:"secondary infection*" OR TITLE_ABS:bacteremia OR TITLE_ABS:bacteraemia OR TITLE_ABS:"bloodstream infection*" OR (MESH:"Bacterial Infections" OR TITLE_ABS:"Bacterial Infections")) AND (SRC:PPR OR SRC:PMC)) AND FIRST_PDATE:[2019-01-01 TO 2020-04-16]`

Criteria the AI planned: **Original patient research** (The report presents original empirical data on patients, rather than only a review, commentary or protocol.); **Confirmed COVID-19 population** (The study includes patients with laboratory-confirmed COVID-19, with results identifiable for that population.); **Relevant bacterial infection** (The study assesses bacterial co-infection at presentation or secondary bacterial infection during illness, including respiratory or bloodstream infection.); **Proportion data available** (The study reports, or appears to permit calculation of, the number or proportion of COVID-19 patients with a relevant bacterial infection.)

## Files

* Network log with every request and response: `docs/reproduction/runs/rapid-classic/openai/network.jsonl` (local only)
* Replay in the browser: home page → *See an example scan* → *Reproduction · rapid (classic) · gpt-6.1-terra*
