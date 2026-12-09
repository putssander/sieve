# Rapid-classic: full texts a person has to open

6 of the 11 are collected and imported (2026-12-08). These 5 included studies are still missing; without them full-text
recall stays at 17 of 24.

**Open in Chrome (Sieve extension loaded): [the 5 missing papers in the Langford project](http://127.0.0.1:8765/#/tools/fulltexts?ids=10.1001%2Fjama.2020.4326%2C10.1001%2Fjamainternmed.2020.0994%2C10.1111%2Fjoim.13063%2C10.1002%2Fppul.24718%2C10.1001%2Fjama.2020.3204&project=p-repro-rapid-classic-nuc&import=demo/p-repro-rapid-classic-nuc.json)**

Press *Start*, or open each DOI yourself in any tab (watch mode). When a site asks you to log in or to confirm you are
human, the page says "✋ Your turn"; the extension takes the PDF once the article shows, and the PDF goes into the
project (step 5) and to Downloads/sieve-pdfs. Then: `node tools/reproduce-import-pdfs.mjs rapid-classic --from nuc`.
The JAMA pages showed a "Just a moment" check to the automated browser; Wiley may need the university's access (library
link or the university VPN).

| PMID | Study | Journal | Link |
|---|---|---|---|
| 32191259 | Arentz M 2020 | JAMA | https://doi.org/10.1001/jama.2020.4326 |
| 32167524 | Wu C 2020 | JAMA Intern Med | https://doi.org/10.1001/jamainternmed.2020.0994 |
| 32220033 | Wu J 2020 | J Intern Med (Wiley) | https://doi.org/10.1111/joim.13063 |
| 32134205 | Xia W 2020 | Pediatr Pulmonol (Wiley) | https://doi.org/10.1002/ppul.24718 |
| 32125362 | Young BE 2020 | JAMA | https://doi.org/10.1001/jama.2020.3204 |
