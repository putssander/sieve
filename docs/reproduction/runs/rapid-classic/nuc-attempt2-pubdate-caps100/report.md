# Reproduction: Langford BJ, So M, Raybardhan S, Leung V, Westwood D, MacFadden DR, Soucy JR, Daneman N (2020). Bacterial co-infection and secondary infection in patients with COVID-19: a living rapid review and meta-analysis. Clin Microbiol Infect 26(12):1622-1629.

Sieve quick scan with auto mode, gemma4-12b (local server http://localhost:18000/v1, through the harness CORS relay), run 2026-12-07. **Unverified pilot data: no person has checked the AI's decisions.**

| | |
|---|---|
| Review | rapid, classic · https://doi.org/10.1016/j.cmi.2020.07.016 |
| Question typed on the home page | What proportion of patients with laboratory-confirmed COVID-19 have a bacterial co-infection at presentation or a secondary bacterial infection (respiratory or bloodstream) during their illness? |
| Purpose · type | answer · rapid |
| Search period (the review's) | 2019-01-01 to 2020-04-16 |
| Records screened | 150 (PubMed 100 of 199, Europe PMC 50 of 656) |
| Kept after AI screening | 18 |
| Run | 17 min · 190 AI calls (2 with the full text shortened to fit a 8192-token context) · 152,208 input (0 cached) · 58,245 output tokens · $0.00 |
| Finished | yes |

## The review's included studies

| Stage | Of 24 included in the review |
|---|---|
| Found by the search | 0/24 (0%) |
| Kept by AI screening | 0/24 (0%) |
| Open-access full text | 0/24 (0%) |
| Cited in the scan's answer | 0/24 (0%) |

| Study | Found | AI screening | Full text | Cited | Why missed |
|---|---|---|---|---|---|
| Arentz M 2020 (PMID 32191259) | no | – | – | – | outside the search period in PubMed |
| Barrasa H 2020 (PMID 32278670) | no | – | – | – | not matched by the PubMed query |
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
| Wang L 2020 (PMID 32240670) | no | – | – | – | not matched by the PubMed query |
| Wang Z 2020 (PMID 32176772) | no | – | – | – | outside the search period in PubMed |
| Wu C 2020 (PMID 32167524) | no | – | – | – | outside the search period in PubMed |
| Wu J 2020 (PMID 32220033) | no | – | – | – | outside the search period in PubMed |
| Wu J 2020 (PMID 32109279) | no | – | – | – | outside the search period in PubMed |
| Xia W 2020 (PMID 32134205) | no | – | – | – | not matched by the PubMed query |
| Yang X 2020 (PMID 32105632) | no | – | – | – | not matched by the PubMed query |
| Young BE 2020 (PMID 32125362) | no | – | – | – | outside the search period in PubMed |
| Zheng F 2020 (PMID 32207032) | no | – | – | – | not matched by the PubMed query |
| Zhou F 2020 (PMID 32171076) | no | – | – | – | not matched by the PubMed query |

## Conclusions side by side

**Review** (Abstract, Implications): Bacterial co-infection is relatively infrequent in hospitalized patients with COVID-19. The majority of these patients may not require empirical antibacterial treatment.

**Sieve scan**: The proportion of patients with laboratory-confirmed COVID-19 who experience bacterial co-infection or secondary infection varies significantly across studies, ranging from 8.2% to 100%. Due to the small number of studies, the heterogeneity of sample sizes (ranging from 1 to 340), and the inclusion of case series and abstracts, the evidence is considered small and heterogeneous.

Agreement (to be judged by a person): ☐ agrees ☐ partly ☐ disagrees ☐ cannot tell

## Search

PubMed: `((COVID-19[tiab] OR SARS-CoV-2[tiab] OR Coronavirus Disease 2019[tiab] OR COVID-19[Mesh]) AND (bacterial co-infection*[tiab] OR secondary bacterial infection*[tiab] OR bacterial pneumonia[tiab] OR bacteremia[tiab] OR sepsis[tiab] OR Bacterial Infections[Mesh] OR Sepsis[Mesh])) AND ("2019/01/01"[dp] : "2020/04/16"[dp])`

Europe PMC: `((TITLE_ABS:"COVID-19" OR TITLE_ABS:"SARS-CoV-2" OR TITLE_ABS:"Coronavirus Disease 2019" OR (MESH:"COVID-19" OR TITLE_ABS:"COVID-19")) AND (TITLE_ABS:"bacterial co-infection*" OR TITLE_ABS:"secondary bacterial infection*" OR TITLE_ABS:"bacterial pneumonia" OR TITLE_ABS:bacteremia OR TITLE_ABS:sepsis OR (MESH:"Bacterial Infections" OR TITLE_ABS:"Bacterial Infections") OR (MESH:"Sepsis" OR TITLE_ABS:"Sepsis")) AND (SRC:PPR OR SRC:PMC)) AND FIRST_PDATE:[2019-01-01 TO 2020-04-16]`

Criteria the AI planned: **Study Type** (Original research (e.g., cohort, case-control, or cross-sectional study)); **Population** (Includes patients with laboratory-confirmed COVID-19 (RT-PCR, Ag test, or clinical diagnosis)); **Outcome** (Reports on the presence or absence of bacterial co-infection or secondary bacterial infection)

## Files

* Network log with every request and response: `docs/reproduction/runs/rapid-classic/nuc/network.jsonl` (local only)
* Replay in the browser: home page → *See an example scan* → *Reproduction · rapid (classic) · gemma4-12b*
