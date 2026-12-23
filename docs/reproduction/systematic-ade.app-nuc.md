# The whole review in the Sieve app: Modi S, Kasmiran KA, Mohd Sharef N, Sharum MY (2024). Extracting adverse drug events from clinical Notes: A systematic review of approaches used. J Biomed Inform 151:104603.

Run `nuc` of tools/reference-e2e.mjs (2026-12-23): every step through the app's own buttons in a Chrome window controlled by the script; model gemma4-12b (local server). **Unverified: no person has checked the AI's decisions.**

## The review's included studies, step by step

The review names 82 included studies; its tables cite 86 (see the reference file for the inconsistencies).

| Step | Still in | |
|---|---|---|
| Search (PubMed, Europe PMC, OpenAlex) + citation search | 72/86 | 13 only through the citation search |
| Kept at title/abstract (Include or Unclear) | 55/86 | as run; with today's decision rule on the same answers: 55/86 |
| Full text found | 26/86 | |
| Included at full text | 19/86 | Include or Unclear: 27/86 |

## Title/abstract decisions of the model

| | Include | Unclear | Exclude | Left for a person (Include + Unclear) |
|---|---|---|---|---|
| As run | 420 | 3054 | 10291 | 3474 |
| Today's decision rule, same answers | 420 | 3054 | 10291 | 3474 |

## Flow (PRISMA 2020) next to the review's

| | Review | Sieve |
|---|---|---|
| Records identified | 5717 (figure) / 5537 (text) | 18142 (PubMed 2026-12-22: 2182; Europe PMC 2026-12-22: 1932; OpenAlex 2026-12-22: 2920; Citation search (OpenAlex) 2026-12-22: 2498; Citation search 2026-12-23: 8610) |
| Duplicates removed | 18 (after screening) | 4377 |
| Screened (title/abstract) | 5107 | 13765 |
| Excluded at title/abstract | 4979 | 10291 |
| Sought for retrieval | 110 | 3474 |
| Not retrieved | – | 2670 |
| Assessed at full text | 100 | 804 |
| Excluded at full text | 18 | 359 |
| Included | 82 | 357 |

## Extraction against the review's tables

Model run on 298 papers.

| Item | Same class as the review | Compared |
|---|---|---|
| Method family (Table 2) | 20 | 34 |
| Mode of extraction (Table 3) | 13 | 17 |

## Per study

| Ref | Study | Found via | Title/abstract | Full text | Full-text decision | Criteria not met (model) |
|---|---|---|---|---|---|---|
| 1 | Davazdahemami 2018 (doi 10.1093/jamia/ocy097) | PubMed | Exclude | no | – |  |
| 2 | El-Allaly 2021 (doi 10.1016/j.ipm.2020.102473) | OpenAlex | Unclear | no | – |  |
| 9 | Dai 2020 (doi 10.1093/jamia/ocz120) | PubMed | Include | no | – |  |
| 10 | Fan 2021 (doi 10.1093/jamia/ocaa218) | PubMed | Include | yes | Unclear | dataset: Unclear |
| 11 | Santiso 2019 (doi 10.1109/JBHI.2018.2879744) | PubMed | Exclude | no | – |  |
| 12 | Tiftikci 2019 (doi 10.1186/s12859-019-3195-5) | PubMed | Include | yes | Include |  |
| 13 | Wunnava 2020 (doi 10.18653/v1/2020.findings-emnlp.306) | OpenAlex | Include | yes | Include |  |
| 14 | Dandala 2019 (doi 10.1007/s40264-018-0764-x) | PubMed | Include | yes | Include |  |
| 15 | Li 2017 (doi 10.1186/s12859-016-1414-x) | Citation search | Exclude | no | – |  |
| 16 | El-Allaly 2022 (doi 10.1016/j.jbi.2021.103968) | PubMed | Include | no | – |  |
| 17 | Narayanan 2022 (doi 10.1016/j.jbi.2021.103960) | PubMed | Include | no | – |  |
| 18 | Li 2018 (doi 10.2196/12159) | PubMed | Include | yes | Include |  |
| 32 | Bagattini 2019 (doi 10.1186/s12911-018-0717-4) | PubMed | Exclude | no | – |  |
| 33 | Zhan 2020 (doi 10.1016/j.artmed.2020.101839) | Citation search (OpenAlex) | Exclude | no | – |  |
| 34 | Bampa 2019 (doi 10.1109/icdmw.2019.00135) | not found | – | no | – |  |
| 35 | Rebane 2020 (doi 10.1016/j.artmed.2020.101942) | PubMed | Unclear | no | – |  |
| 36 | Dong 2021 (doi 10.1109/ICMTMA52658.2021.00119) | OpenAlex | Exclude | no | – |  |
| 37 | Wunnava 2019 (doi 10.1007/s40264-018-0765-9) | PubMed | Include | yes | Include |  |
| 39 | Narayanan 2020 (doi 10.18653/v1/2020.clinicalnlp-1.6) | OpenAlex | Include | yes | Include |  |
| 40 | Negi 2019 (doi 10.1016/j.imu.2019.100190) | OpenAlex | Include | no | – |  |
| 41 | Iqbal 2017 (doi 10.1371/journal.pone.0187121) | PubMed | Include | yes | Unclear | dataset: Unclear |
| 42 | Kaas-Hansen 2022 (doi 10.1111/bcpt.13773) | PubMed | Exclude | no | – |  |
| 43 | Sutphin 2020 (doi 10.1016/j.jbi.2020.103552) | PubMed | Include | yes | Include |  |
| 44 | Gaspar 2022 (doi 10.2196/40456) | PubMed | Unclear | yes | Unclear | ner_re: Unclear; dataset: Unclear |
| 46 | Tang 2019 (doi 10.1016/j.ijmedinf.2019.04.017) | PubMed | Include | no | – |  |
| 47 | Xu 2021 (doi 10.1109/iaeac50856.2021.9390651) | OpenAlex | Include | no | – |  |
| 48 | Yadav 2020 (doi 10.1109/tcbb.2020.3020016) | PubMed | Include | yes | Unclear | dataset: Unclear |
| 49 | Alimova 2020 (doi 10.1016/j.jbi.2020.103382) | Citation search (OpenAlex) | Include | no | – |  |
| 50 | Jain 2021 (doi 10.1186/s12859-021-04249-7) | PubMed | Include | yes | Include |  |
| 51 | Duan 2021 (doi 10.3389/fnbot.2021.635492) | not found | – | no | – |  |
| 52 | Florez 2019 (doi 10.1145/3364908.3365295) | OpenAlex | Include | no | – |  |
| 53 | Chen 2021 (doi 10.1109/ICCC54389.2021.9674535) | not found | – | no | – |  |
| 54 | Wei 2020 (doi 10.1093/jamia/ocz063) | PubMed | Include | no | – |  |
| 55 | Chapman 2019 (doi 10.1007/s40264-018-0763-y) | PubMed | Include | yes | Include |  |
| 56 | Alfattni 2021 (doi 10.2196/24678) | PubMed | Include | yes | Include |  |
| 57 | Xu 2017  | Citation search | Include | no | – |  |
| 58 | Dandala 2017  | Citation search | Include | no | – |  |
| 61 | Personeni 2017 (doi 10.1186/s13326-017-0137-x) | Citation search (OpenAlex) | Exclude | yes | Include |  |
| 64 | Tao 2019 (doi 10.3233/shti190249) | PubMed | Include | no | – |  |
| 65 | Henriksson 2015 (doi 10.1016/j.jbi.2015.08.013) | PubMed | Include | no | – |  |
| 66 | Li 2020 (doi 10.1109/ACCESS.2020.2979452) | OpenAlex | Exclude | no | – |  |
| 67 | Noor 2022 (doi 10.1155/2022/9132477) | not found | – | no | – |  |
| 68 | Yang 2019 (doi 10.1007/s40264-018-0761-0) | PubMed | Include | yes | Include |  |
| 70 | Shi 2021 (doi 10.1016/j.neunet.2020.10.012) | not found | – | no | – |  |
| 72 | Siegersma 2022 (doi 10.2196/31063) | PubMed | Unclear | yes | Unclear | dataset: Unclear |
| 73 | Yang 2020 (doi 10.1093/jamia/ocz144) | PubMed | Include | no | – |  |
| 74 | Mahendran 2021  | PubMed | Include | yes | Include |  |
| 76 |    | OpenAlex | Exclude | no | – |  |
| 78 | Li   | not found | – | no | – |  |
| 79 | Hiba 2023 (doi 10.1007/978-3-031-29857-8_95) | OpenAlex | Include | yes | Include |  |
| 80 | Mcmaster 2023 (doi 10.1016/j.jbi.2022.104265) | PubMed | Include | yes | Unclear | dataset: Unclear |
| 81 | ValizadehAslani 2023 (doi 10.1093/bib/bbad226) | PubMed | Unclear | no | – |  |
| 82 | Veena 2019 (doi 10.1109/icicict46008.2019.8993274) | not found | – | no | – |  |
| 83 | Tan 2016 (doi 10.1089/adt.2016.742) | Citation search (OpenAlex) | Exclude | yes | Exclude | ner_re: No |
| 84 | Pratap 2020  | PubMed | Include | no | – |  |
| 85 | Lamy 2021 (doi 10.1016/j.artmed.2021.102074) | not found | – | no | – |  |
| 86 | Wasylewicz 2022 (doi 10.1111/bcp.15068) | PubMed | Include | no | – |  |
| 87 | Miller 2019 (doi 10.18653/v1/W19-1903) | PubMed | Include | yes | Include |  |
| 88 | Sanyal 2022 (doi 10.1016/j.jbi.2021.103969) | PubMed | Include | no | – |  |
| 89 | Dai 2017  | Citation search | Unclear | no | – |  |
| 90 | Zhao 2018 (doi 10.1109/iccse.2018.8468701) | not found | – | no | – |  |
| 91 | Bekoulis 2018 (doi 10.1016/j.eswa.2018.07.032) | Citation search | Unclear | no | – |  |
| 92 | Suárez-Paniagua 2019 (doi 10.1016/j.jbi.2019.103285) | PubMed | Exclude | no | – |  |
| 93 | Christopoulou 2020 (doi 10.1093/jamia/ocz101) | PubMed | Include | yes | Include |  |
| 94 | Ju 2020 (doi 10.1093/jamia/ocz075) | PubMed | Include | yes | Include |  |
| 95 | Sarrouti 2020 (doi 10.1007/978-3-030-36664-3_3) | OpenAlex | Unclear | yes | Unclear | dataset: Unclear |
| 96 | Santiso 2021 (doi 10.1016/j.cmpb.2020.105891) | PubMed | Unclear | no | – |  |
| 97 | Tran 2021 (doi 10.1145/3423209) | PubMed | Include | yes | Include |  |
| 98 | Jouffroy 2021 (doi 10.2196/17934) | Citation search (OpenAlex) | Exclude | yes | – |  |
| 99 | Ma 2022 (doi 10.3390/app12031532) | not found | – | no | – |  |
| 100 | Liao 2022  | not found | – | no | – |  |
| 101 | Liu 2022 (doi 10.1109/ijcnn55064.2022.9892647) | not found | – | no | – |  |
| 102 | Mohammadi 2023 (doi 10.1016/j.imu.2023.101246) | OpenAlex | Exclude | no | – |  |
| 103 | Zhang 2018 (doi 10.1093/bioinformatics/btx659) | Citation search (OpenAlex) | Exclude | yes | – |  |
| 104 | Cocos 2017  | not found | – | no | – |  |
| 105 | Belousov 2017  | OpenAlex | Include | no | – |  |
| 106 | Banerji 2020 (doi 10.1016/j.jaip.2019.12.007) | PubMed | Include | yes | Unclear | dataset: Unclear |
| 107 | Chen 2020 (doi 10.1093/jamia/ocz141) | PubMed | Include | no | – |  |
| 108 | Martinez 2017  | not found | – | no | – |  |
| 109 | Oleynik 2019 (doi 10.1093/jamia/ocz149) | Citation search (OpenAlex) | Exclude | yes | Exclude | ade: No; ner_re: No; dataset: Unclear; detection: No |
| 110 | Munkhdalai 2018 (doi 10.2196/preprints.9361) | PubMed | Include | yes | Include |  |
| 111 | Dey 2018 (doi 10.1186/s12859-018-2544-0) | PubMed | Exclude | no | – |  |
| 112 | Du 2021 (doi 10.1093/jamia/ocab014) | PubMed | Include | no | – |  |
| 113 | Liu 2020  | PubMed | Include | no | – |  |
| 114 | Gu 2017  | Citation search | Unclear | no | – |  |
| 115 | Zhang 2018 (doi 10.1109/BIBM.2018.8621286) | OpenAlex | Unclear | no | – |  |

## Included by the model, not by the review: 132

Each is either a model error or a study the review missed; a person checks them.

- Functional evaluation of out-of-the-box text-mining tools for data-mining tasks. (2015, doi 10.1136/amiajnl-2014-002902)
- Combining automatic table classification and relationship extraction in extracting anticancer drug-side effect pairs from full-text articles. (2015, doi 10.1016/j.jbi.2014.10.002)
- Comparing a knowledge-driven approach to a supervised machine learning approach in large-scale extraction of drug-side effect relationships from free-text biomedical literature. (2015, doi 10.1186/1471-2105-16-s5-s6)
- Identification of Adverse Drug Events from Free Text Electronic Patient Records and Information in a Large Mental Health Case Register. (2015, doi 10.1371/journal.pone.0134208)
- The SIDER database of drugs and side effects. (2016, doi 10.1093/nar/gkv1075)
- CD-REST: a system for extracting chemical-induced disease relation in literature. (2016, doi 10.1093/database/baw036)
- Efficient chemical-disease identification and relationship extraction using Wikipedia to improve recall. (2016, doi 10.1093/database/baw039)
- Adverse Events in Robotic Surgery: A Retrospective Study of 14 Years of FDA Data. (2016, doi 10.1371/journal.pone.0151470)
- HITSZ_CDR: an end-to-end chemical and disease relation extraction system for BioCreative V. (2016, doi 10.1093/database/baw077)
- Combining machine learning, crowdsourcing and expert knowledge to detect chemical-induced diseases in text. (2016, doi 10.1093/database/baw094)
- Accuracy of an automated knowledge base for identifying drug adverse reactions. (2017, doi 10.1016/j.jbi.2016.12.005)
- Embedding of semantic predications. (2017, doi 10.1016/j.jbi.2017.03.003)
- Systematic drug repositioning through mining adverse event data in ClinicalTrials.gov. (2017, doi 10.7717/peerj.3154)
- DES-ncRNA: A knowledgebase for exploring information about human micro and long noncoding RNAs based on literature-mining. (2017, doi 10.1080/15476286.2017.1312243)
- LimTox: a web tool for applied text mining of adverse event and toxicity associations of compounds, drugs and genes. (2017, doi 10.1093/nar/gkx462)
- Reverse translation of adverse event reports paves the way for de-risking preclinical off-targets. (2017, doi 10.7554/elife.25818)
- Discovering adverse drug events combining spontaneous reports with electronic medical records: a case study of conventional DMARDs and biologics for rheumatoid arthritis. (2017)
- Markov Logic Networks for Adverse Drug Event Extraction from Text. (2017, doi 10.1007/s10115-016-0980-6)
- Identifying natural health product and dietary supplement information within adverse event reporting systems. (2018, doi 10.1142/9789813235533_0025)
- Adverse Drug Event Discovery Using Biomedical Literature: A Big Data Neural Network Adventure. (2017, doi 10.2196/medinform.9170)
- A dataset of 200 structured product labels annotated for adverse drug reactions. (2018, doi 10.1038/sdata.2018.1)
- Chemical-induced disease extraction via recurrent piecewise convolutional neural networks. (2018, doi 10.1186/s12911-018-0629-3)
- Annotation and detection of drug effects in text for pharmacovigilance. (2018, doi 10.1186/s13321-018-0290-y)
- Detecting Pharmacovigilance Signals Combining Electronic Medical Records With Spontaneous Reports: A Case Study of Conventional Disease-Modifying Antirheumatic Drugs for Rheumatoid Arthritis. (2018, doi 10.3389/fphar.2018.00875)
- UArizona at the MADE1.0 NLP Challenge. (2018)
- Comparison of 2 Natural Language Processing Methods for Identification of Bleeding Among Critically Ill Patients. (2018, doi 10.1001/jamanetworkopen.2018.3451)
- Overview of the First Natural Language Processing Challenge for Extracting Medication, Indication, and Adverse Drug Events from Electronic Health Record Notes (MADE 1.0). (2019, doi 10.1007/s40264-018-0762-z)
- Inferring Drug-Protein⁻Side Effect Relationships from Biomedical Text. (2019, doi 10.3390/genes10020159)
- Linking entities through an ontology using word embeddings and syntactic re-ranking. (2019, doi 10.1186/s12859-019-2678-8)
- Complementing Observational Signals with Literature-Derived Distributed Representations for Post-Marketing Drug Surveillance. (2020, doi 10.1007/s40264-019-00872-9)
- PGxMine: Text mining for curation of PharmGKB. (2020, doi 10.1142/9789811215636_0054)
- Understanding the research landscape of major depressive disorder via literature mining: an entity-level analysis of PubMed data from 1948 to 2017. (2018, doi 10.1093/jamiaopen/ooy001)
- Inferring new relations between medical entities using literature curated term co-occurrences. (2019, doi 10.1093/jamiaopen/ooz022)
- A Modified Skip-Gram Algorithm for Extracting Drug-Drug Interactions from AERS Reports. (2020, doi 10.1155/2020/1747413)
- Extraction of Information Related to Drug Safety Surveillance From Electronic Health Record Notes: Joint Modeling of Entities and Relations Using Knowledge-Aware Neural Attentive Models. (2020, doi 10.2196/18417)
- Detecting and Filtering Immune-Related Adverse Events Signal Based on Text Mining and Observational Health Data Sciences and Informatics Common Data Model: Framework Development Study. (2020, doi 10.2196/17353)
- Hybrid phenotype mining method for investigating off-target protein and underlying side effects of anti-tumor immunotherapy. (2020, doi 10.1186/s12911-020-1105-4)
- Ontological Organization and Bioinformatic Analysis of Adverse Drug Reactions From Package Inserts: Development and Usability Study. (2020, doi 10.2196/20443)
- ADE Eval: An Evaluation of Text Processing Systems for Adverse Event Extraction from Drug Labels for Pharmacovigilance. (2021, doi 10.1007/s40264-020-00996-3)
- Toward Preparing a Knowledge Base to Explore Potential Drugs and Biomedical Entities Related to COVID-19: Automated Computational Approach. (2020, doi 10.2196/21648)
- Using computable knowledge mined from the literature to elucidate confounders for EHR-based pharmacovigilance. (2021, doi 10.1016/j.jbi.2021.103719)
- InferBERT: A Transformer-Based Causal Inference Framework for Enhancing Pharmacovigilance. (2021, doi 10.3389/frai.2021.659622)
- DICE: A Drug Indication Classification and Encyclopedia for AI-Based Indication Extraction. (2021, doi 10.3389/frai.2021.711467)
- Adverse Drug Event Prediction Using Noisy Literature-Derived Knowledge Graphs: Algorithm Development and Validation. (2021, doi 10.2196/32730)
- HLA-SPREAD: a natural language processing based resource for curating HLA association from PubMed abstracts. (2022, doi 10.1186/s12864-021-08239-0)
- Automated Drug Coding Using Artificial Intelligence: An Evaluation of WHODrug Koda on Adverse Event Reports. (2022, doi 10.1007/s40264-022-01162-7)
- Analyzing adverse drug reaction using statistical and machine learning methods: A systematic review. (2022, doi 10.1097/md.0000000000029387)
- Combining Machine Learning with a Rule-Based Algorithm to Detect and Identify Related Entities of Documented Adverse Drug Reactions on Hospital Discharge Summaries. (2022, doi 10.1007/s40264-022-01196-x)
- DILI C : An AI-Based Classifier to Search for Drug-Induced Liver Injury Literature. (2022, doi 10.3389/fgene.2022.867946)
- Utilizing Deep Learning for Detecting Adverse Drug Events in Structured and Unstructured Regulatory Drug Data Sets. (2022, doi 10.1007/s40290-022-00434-y)
- Decoding kinase-adverse event associations for small molecule kinase inhibitors. (2022, doi 10.1038/s41467-022-32033-5)
- IMSE: interaction information attention and molecular structure based drug drug interaction extraction. (2022, doi 10.1186/s12859-022-04876-8)
- dialogi: Utilising NLP With Chemical and Disease Similarities to Drive the Identification of Drug-Induced Liver Injury Literature. (2022, doi 10.3389/fgene.2022.894209)
- Applications for open access normalized synthesis in metastatic prostate cancer trials. (2022, doi 10.3389/frai.2022.984836)
- Developing EMR-based algorithms to Identify hospital adverse events for health system performance evaluation and improvement: Study protocol. (2022, doi 10.1371/journal.pone.0275250)
- Knowledge4COVID-19: A semantic-based approach for constructing a COVID-19 related knowledge graph from various sources and analyzing treatments' toxicities. (2023, doi 10.1016/j.websem.2022.100760)
- LiSA: an assisted literature search pipeline for detecting serious adverse drug events with deep learning. (2022, doi 10.1186/s12911-022-02085-0)
- Supervised Relation Extraction Between Suicide-Related Entities and Drugs: Development and Usability Study of an Annotated PubMed Corpus. (2023, doi 10.2196/41100)
- Developing a Knowledge Graph for Pharmacokinetic Natural Product-Drug Interactions. (2023, doi 10.1016/j.jbi.2023.104341)
- COVID-19Base v3: Update of the knowledgebase for drugs and biomedical entities linked to COVID-19. (2023, doi 10.3389/fpubh.2023.1125917)
- Clinical concept and relation extraction using prompt-based machine reading comprehension. (2023, doi 10.1093/jamia/ocad107)
- Automatic Extraction of Comprehensive Drug Safety Information from Adverse Drug Event Narratives in the Korea Adverse Event Reporting System Using Natural Language Processing Techniques. (2023, doi 10.1007/s40264-023-01323-2)
- Research on named entity recognition of adverse drug reactions based on NLP and deep learning. (2023, doi 10.3389/fphar.2023.1121796)
- Provision and Characterization of a Corpus for Pharmaceutical, Biomedical Named Entity Recognition for Pharmacovigilance: Evaluation of Language Registers and Training Data Sufficiency. (2023, doi 10.1007/s40264-023-01322-3)
- Generalizability of machine learning methods in detecting adverse drug events from clinical narratives in electronic medical records. (2023, doi 10.3389/fphar.2023.1218679)
- Artificial Intelligence-Enabled Software Prototype to Inform Opioid Pharmacovigilance From Electronic Health Records: Development and Usability Study. (2023, doi 10.2196/45000)
- Natural language processing with machine learning methods to analyze unstructured patient-reported outcomes derived from electronic health records: A systematic review. (2023, doi 10.1016/j.artmed.2023.102701)
- Optimizing Signal Management in a Vaccine Adverse Event Reporting System: A Proof-of-Concept with COVID-19 Vaccines Using Signs, Symptoms, and Natural Language Processing. (2024, doi 10.1007/s40264-023-01381-6)
- Deciphering drug discovery and microbial pathogenesis research in tuberculosis during the two decades of postgenomic era using entity mining approach. (2023, doi 10.1007/s00203-023-03776-6)
- Chemical-induced disease relation extraction with various linguistic features (2016, doi 10.1093/database/baw042)
- Editorial: Critical assessment of massive data analysis (CAMDA) annual conference 2021 (2023, doi 10.3389/fgene.2023.1154398)
- Study of the Drug-related Adverse Events with the Help of Electronic Health Records and Natural Language Processing (2023, doi 10.14569/ijacsa.2023.01406148)
- ADEQA: A Question Answer based approach for joint ADE-Suspect Extraction using Sequence-To-Sequence Transformers (2023, doi 10.18653/v1/2023.bionlp-1.17)
- BioDEX: Large-Scale Biomedical Adverse Drug Event Extraction for Real-World Pharmacovigilance (2023, doi 10.18653/v1/2023.findings-emnlp.896)
- Artificial Intelligence Applied to Pharmacovigilance: Evaluation of Critical Issues in Relation to Real Opportunities (2022, doi 10.31080/asps.2022.06.0910)
- A Method for Plotting Disease Drug Analysis and Its Complications by Combining Sources of Scientific Documents Using Deep Learning Method with Drug Repurposing: Case Study Metformin (2022, doi 10.5772/intechopen.107858)
- NICTmed at the NCTIR-16 Real-MedNLP Task (2022, doi 10.20736/0002002303)
- A Weighted Online Recurrent Extreme Learning Machine-Based Method for Disease Names Recognition (2022, doi 10.1007/978-3-030-90633-7_60)
- PHEE: A Dataset for Pharmacovigilance Event Extraction from Text (2022, doi 10.18653/v1/2022.emnlp-main.376)
- Automatic Extraction of Adverse Drug Reactions from Summary of Product Characteristics (2021, doi 10.3390/app11062663)
- Improving Clinical Document Understanding on COVID-19 Research with Spark NLP (2020, doi 10.48550/arxiv.2012.04005)
- Single Concatenated Input is Better than Indenpendent Multiple-input for CNNs to Predict Chemical-induced Disease Relation from Literature (2020, doi 10.25073/2588-1086/vnucsce.237)
- The Amalgamation of Machine Learning and LSTM Techniques for Pharmacovigilance (2020, doi 10.1007/978-981-15-2407-3_17)
- Healthcare NER Models Using Language Model Pretraining (2020, doi 10.48550/arxiv.1910.11241)
- Adverse Drug Reaction Mentions Extraction from Drug Labels: An Experimental Study (2019, doi 10.1007/978-3-030-11884-6_21)
- Improving RNN with Attention and Embedding for Adverse Drug Reactions (2017, doi 10.1145/3079452.3079501)
- BioBERT: a pre-trained biomedical language representation model for biomedical text mining. (2020, doi 10.1093/bioinformatics/btz682)
- A large language model for electronic health records. (2022, doi 10.1038/s41746-022-00742-2)
- Integrating shortest dependency path and sentence sequence into a deep learning framework for relation extraction in clinical text. (2019, doi 10.1186/s12911-019-0736-9)
- A study of generative large language model for medical research and healthcare. (2023, doi 10.1038/s41746-023-00958-w)
- Multichannel Convolutional Neural Network for Biological Relation Extraction. (2016, doi 10.1155/2016/1850404)
- Data-driven analysis of biomedical literature suggests broad-spectrum benefits of culinary herbs and spices. (2018, doi 10.1371/journal.pone.0198030)
- Named Entity Recognition in Electronic Health Records: A Methodological Review. (2023, doi 10.4258/hir.2023.29.4.286)
- Exploiting sequence labeling framework to extract document-level relations from biomedical texts. (2020, doi 10.1186/s12859-020-3457-2)
- Modeling polypharmacy side effects with graph convolutional networks. (2018, doi 10.1093/bioinformatics/bty294)
- KnowLife: a versatile approach for constructing a large knowledge graph for biomedical sciences. (2015, doi 10.1186/s12859-015-0549-5)
- Medical terminology-based computing system: a lightweight post-processing solution for out-of-vocabulary multi-word terms. (2022, doi 10.3389/fmolb.2022.928530)
- DeepCausality: A general AI-powered causal inference framework for free text: A case study of LiverTox. (2022, doi 10.3389/frai.2022.999289)
- A review of drug knowledge discovery using BioNLP and tensor or matrix decomposition. (2019, doi 10.5808/gi.2019.17.2.e18)
- PASCLex: A comprehensive post-acute sequelae of COVID-19 (PASC) symptom lexicon derived from electronic health record clinical notes. (2022, doi 10.1016/j.jbi.2021.103951)
- Ontology-based literature mining and class effect analysis of adverse drug reactions associated with neuropathy-inducing drugs. (2018, doi 10.1186/s13326-018-0185-x)
- A global network of biomedical relationships derived from text. (2018, doi 10.1093/bioinformatics/bty114)
- PharmGKB, an Integrated Resource of Pharmacogenomic Knowledge. (2021, doi 10.1002/cpz1.226)
- Advancing the State of the Art in Clinical Natural Language Processing through Shared Tasks. (2018, doi 10.1055/s-0038-1667079)
- Extractive Clinical Question-Answering With Multianswer and Multifocus Questions: Data Set Development and Evaluation Study. (2023, doi 10.2196/41818)
- Future of ChatGPT in Pharmacovigilance. (2023, doi 10.1007/s40264-023-01315-2)
- Predicting relations between SOAP note sections: The value of incorporating a clinical information model. (2023, doi 10.1016/j.jbi.2023.104360)
- A comparison of few-shot and traditional named entity recognition models for medical text. (2022, doi 10.1109/ichi54592.2022.00024)
- Medical Information Extraction in the Age of Deep Learning. (2020, doi 10.1055/s-0040-1702001)
- A survey on clinical natural language processing in the United Kingdom from 2007 to 2022. (2022, doi 10.1038/s41746-022-00730-6)
- PALM-IST: Pathway Assembly from Literature Mining--an Information Search Tool. (2015, doi 10.1038/srep10021)
- Proton Pump Inhibitors and the Risk for Fracture at Specific Sites: Data Mining of the FDA Adverse Event Reporting System. (2017, doi 10.1038/s41598-017-05552-1)
- An annotated corpus with nanomedicine and pharmacokinetic parameters. (2017, doi 10.2147/ijn.s137117)
- The Impact of Pretrained Language Models on Negation and Speculation Detection in Cross-Lingual Medical Text: Comparative Study. (2020, doi 10.2196/18953)
- Chemical-induced disease relation extraction via convolutional neural network. (2017, doi 10.1093/database/bax024)
- Biomedical relation extraction via knowledge-enhanced reading comprehension. (2022, doi 10.1186/s12859-021-04534-5)
- Document-Level Biomedical Relation Extraction Leveraging Pretrained Self-Attention Structure and Entity Replacement: Algorithm and Pretreatment Method Validation Study. (2020, doi 10.2196/17644)
- Introduction: selected extended articles from the 2nd International Workshop on Semantics-Powered Data Analytics (SEPDA 2017). (2018, doi 10.1186/s12911-018-0624-8)
- Mining Biomedical Literature to Explore Interactions between Cancer Drugs and Dietary Supplements. (2015)
- Study of serious adverse drug reactions using FDA-approved drug labeling and MedDRA. (2019, doi 10.1186/s12859-019-2628-5)
- Improving chemical disease relation extraction with rich features and weakly labeled data. (2016, doi 10.1186/s13321-016-0165-z)
- Document-Level Biomedical Relation Extraction Using Graph Convolutional Network and Multihead Attention: Algorithm Development and Validation. (2020, doi 10.2196/17638)
- Chemical-induced disease relation extraction via attention-based distant supervision. (2019, doi 10.1186/s12859-019-2884-4)
- A document level neural model integrated domain knowledge for chemical-induced disease relations. (2018, doi 10.1186/s12859-018-2316-x)
- Adverse drug reaction detection via a multihop self-attention mechanism. (2019, doi 10.1186/s12859-019-3053-5)
- LPTK: a linguistic pattern-aware dependency tree kernel approach for the BioCreative VI CHEMPROT task. (2018, doi 10.1093/database/bay108)
- COVIDPUBGRAPH: A FAIR Knowledge Graph of COVID-19 Publications. (2022, doi 10.1038/s41597-022-01298-2)
- PGxO and PGxLOD: a reconciliation of pharmacogenomic knowledge of various provenances, enabling further comparison. (2019, doi 10.1186/s12859-019-2693-9)
- Meta-path Based Prioritization of Functional Drug Actions with Multi-Level Biological Networks. (2019, doi 10.1038/s41598-019-41814-w)
- Mining FDA resources to compute population-specific frequencies of adverse drug reactions. (2017, doi 10.1109/bibm.2017.8217935)
- Monitoring biomedical literature for post-market safety purposes by analyzing networks of text-based coded information. (2017)
- CID-GCN: An Effective Graph Convolutional Networks for Chemical-Induced Disease Relation Extraction. (2021, doi 10.3389/fgene.2021.624307)

