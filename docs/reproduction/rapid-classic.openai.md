# Reproduction: Langford BJ, So M, Raybardhan S, Leung V, Westwood D, MacFadden DR, Soucy JR, Daneman N (2020). Bacterial co-infection and secondary infection in patients with COVID-19: a living rapid review and meta-analysis. Clin Microbiol Infect 26(12):1622-1629.

Sieve quick scan with auto mode, gpt-6.1-terra (OpenAI API), run 2026-12-07. **Unverified pilot data: no person has checked the AI's decisions.**

| | |
|---|---|
| Review | rapid, classic · https://doi.org/10.1016/j.cmi.2020.07.016 |
| Question typed on the home page | What proportion of patients with laboratory-confirmed COVID-19 have a bacterial co-infection at presentation or a secondary bacterial infection (respiratory or bloodstream) during their illness? |
| Purpose · type | answer · rapid |
| Search period (the review's) | published from 2019-01-01 and in each database by 2020-04-16 (the search date) (end: PubMed [edat], Europe PMC FIRST_IDATE; start: publication date) |
| Records screened | 242 (PubMed 144 of 144, Europe PMC 100 of 376) |
| Kept after AI screening | 43 |
| Run | 30.5 min · 332 AI calls · 528,480 input (0 cached) · 178,303 output tokens · $1.42 |
| Finished | yes |

## The review's included studies

| Stage | Of 24 included in the review |
|---|---|
| Found by the search | 4/24 (17%) |
| Kept by AI screening | 4/24 (17%) |
| Open-access full text | 3/24 (13%) |
| Cited in the scan's answer | 3/24 (13%) |

| Study | Found | AI screening | Full text | Cited | Why missed |
|---|---|---|---|---|---|
| Arentz M 2020 (PMID 32191259) | no | – | – | – | not matched by the PubMed query |
| Barrasa H 2020 (PMID 32278670) | no | – | – | – | not matched by the PubMed query |
| Bhatraju PK 2020 (PMID 32227758) | no | – | – | – | not matched by the PubMed query |
| Cai Q 2020 (PMID 32239761) | no | – | – | – | not matched by the PubMed query |
| Chen N 2020 (PMID 32007143) | no | – | – | – | not matched by the PubMed query |
| Chen T 2020 (PMID 32279081) | no | – | – | – | not matched by the PubMed query |
| Feng Y 2020 (PMID 32275452) | no | – | – | – | not matched by the PubMed query |
| Lian J 2020 (PMID 32211844) | no | – | – | – | not matched by the PubMed query |
| Ling L 2020 (PMID 32248675) | yes | Unclear: failed confirmed_covid_19, usable_study_population | yes | yes |  |
| Liu W 2020 (PMID 32118640) | no | – | – | – | not matched by the PubMed query |
| Liu Y 2020 (PMID 32048163) | no | – | – | – | not matched by the PubMed query |
| Mo P 2020 (PMID 32173725) | no | – | – | – | not matched by the PubMed query |
| Pongpirul WA 2020 (PMID 32267826) | yes | Unclear: failed relevant_bacterial_infec, usable_study_population | yes | yes |  |
| Tan YP 2020 (PMID 32302953) | no | – | – | – | outside the search period in PubMed |
| Wang L 2020 (PMID 32240670) | yes | Unclear: failed confirmed_covid_19 | yes | yes |  |
| Wang Z 2020 (PMID 32176772) | no | – | – | – | not matched by the PubMed query |
| Wu C 2020 (PMID 32167524) | no | – | – | – | not matched by the PubMed query |
| Wu J 2020 (PMID 32220033) | no | – | – | – | not matched by the PubMed query |
| Wu J 2020 (PMID 32109279) | no | – | – | – | not matched by the PubMed query |
| Xia W 2020 (PMID 32134205) | yes | Unclear: failed relevant_bacterial_infec, usable_study_population | – | – |  |
| Yang X 2020 (PMID 32105632) | no | – | – | – | not matched by the PubMed query |
| Young BE 2020 (PMID 32125362) | no | – | – | – | not matched by the PubMed query |
| Zheng F 2020 (PMID 32207032) | no | – | – | – | not matched by the PubMed query |
| Zhou F 2020 (PMID 32171076) | no | – | – | – | not matched by the PubMed query |

## Conclusions side by side

**Review** (Abstract, Implications): Bacterial co-infection is relatively infrequent in hospitalized patients with COVID-19. The majority of these patients may not require empirical antibacterial treatment.

**Sieve scan**: The supplied evidence does not support a reliable proportion for bacterial co-infection at presentation or secondary bacterial infection during COVID-19 illness [32267826] [32248675] [32240670]. One hospital study reported bacterial infection during the stay in 143 cases (42.8%), but its denominator and infection timing were unclear [32240670]. The few relevant studies were small or highly selected and used heterogeneous or incompletely reported methods, so their results should not be pooled [32267826] [32248675] [32240670] [32291399].

Agreement (to be judged by a person): ☐ agrees ☐ partly ☐ disagrees ☐ cannot tell

## Search

PubMed: `((COVID-19[Mesh] OR SARS-CoV-2[Mesh] OR "COVID-19"[tiab] OR "SARS-CoV-2"[tiab] OR coronavirus*[tiab]) AND ("Bacterial Infections"[Mesh] OR "Pneumonia, Bacterial"[Mesh] OR Coinfection[Mesh] OR "bacterial infection*"[tiab] OR "bacterial pneumonia"[tiab] OR coinfect*[tiab] OR "co-infection"[tiab] OR "secondary infection*"[tiab] OR "bloodstream infection*"[tiab] OR bacter?emia[tiab])) AND ("2019/01/01"[dp] : "3000/12/31"[dp]) AND ("1800/01/01"[edat] : "2020/04/16"[edat])`

Europe PMC: `(((MESH:"COVID-19" OR TITLE_ABS:"COVID-19") OR (MESH:"SARS-CoV-2" OR TITLE_ABS:"SARS-CoV-2") OR TITLE_ABS:"COVID-19" OR TITLE_ABS:"SARS-CoV-2" OR TITLE_ABS:coronavirus*) AND ((MESH:"Bacterial Infections" OR TITLE_ABS:"Bacterial Infections") OR (MESH:"Pneumonia, Bacterial" OR TITLE_ABS:"Pneumonia, Bacterial") OR (MESH:"Coinfection" OR TITLE_ABS:"Coinfection") OR TITLE_ABS:"bacterial infection*" OR TITLE_ABS:"bacterial pneumonia" OR TITLE_ABS:coinfect* OR TITLE_ABS:"co-infection" OR TITLE_ABS:"secondary infection*" OR TITLE_ABS:"bloodstream infection*" OR TITLE_ABS:bacter?emia) AND (SRC:PPR OR SRC:PMC)) AND FIRST_PDATE:[2019-01-01 TO 3000-12-31] AND FIRST_IDATE:[1800-01-01 TO 2020-04-16]`

Criteria the AI planned: **Confirmed COVID-19** (The study includes patients with laboratory-confirmed COVID-19.); **Relevant bacterial infection** (The study assesses bacterial co-infection at presentation or secondary bacterial infection during illness, including respiratory or bloodstream infection.); **Usable study population** (The study includes a COVID-19 population from which a proportion with bacterial infection is reported or could potentially be calculated.); **Original research** (The report presents original patient-level research, such as a cohort, case series or trial; it is not solely a review, commentary or individual case report.)

## Files

* Network log with every request and response: `docs/reproduction/runs/rapid-classic/openai/network.jsonl` (local only)
* Replay in the browser: home page → *See an example scan* → *Reproduction · rapid (classic) · gpt-6.1-terra*
