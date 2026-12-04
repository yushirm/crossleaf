# Local inquiry desk

The inquiry desk is the first question-driven study workflow, not a question-answering model. It runs entirely against the open in-memory corpus. It neither transmits a question or a passage nor generates a philosophical answer.

Enter a question or a few content words, select an edition if desired, and choose Find source material. Questions are limited to 300 UTF-16 code units and 24 distinct search terms. The small English question-word list removes common grammatical words; standalone negation words remain visible in term coverage but are not interpreted and cannot produce a candidate by themselves. Contractions are tokenised literally, not expanded or interpreted. The desk searches the text of eligible passages only, not book titles, locators or review notes. Labelled publication matter and contents, including structural kind contents, are excluded. Whole Unicode tokens use the existing Latin accent, dash and Indic join-control normalization; no stemming, translation or semantic similarity is claimed.

Three distinct lists preserve evidence status:

- Passage text matches: ranked by number of distinct matched search terms, with corpus order on ties. Report the total number of matches and the number containing all terms. The highlighted span is the first matched content word, not a claim that all search terms occur together. Matching all terms is not entailment.
- Vocabulary expansion matches: recognise the longest whole alias or editorial gloss phrase in the question at each token position, then find literal vocabulary mentions using the existing source spans. A passage matching multiple concepts is grouped once with a separate exact span per concept, ranked by the number of recognised concepts matched. Its preview highlights the first concept's span and identifies the additional matched concepts. Glosses and aliases do not establish philosophical equivalence.
- Private reviews involving recognised concepts: separately listed user assessments with explicit direction for relationships. They may not answer the question. Existing supplied concept graphs do not receive private vocabulary expansion; their text remains searchable.

Each list displays at most 40 records, with total counts and the active edition scope. The lists can overlap. Refine the question or edition to narrow results. Exact UTF-16 spans open in the existing reader, where the full source, edition, attribution, adjacent context, comparison pins and review tools remain available.

A question with no usable terms prompts for a more specific query. No candidates means insufficient retrieved evidence, not proof of a negative claim. Even when candidates exist, the desk does not generate an answer, infer relationships or assign confidence. Literal keyword matching cannot resolve questions about negation, causation, historical context or competing interpretations. Unclassified text is not verified teaching.

Questions and results are session-only. Re-entering the desk retains the last submitted question and current draft. Changing the edition filter or a private notebook refreshes the submitted search without clearing the open comparison or reader draft; successful corpus replacement resets the question. No new database, external dependency, model or public export is introduced.

## Next gate

Measure lookup latency and relevance against the actual library and a small human-reviewed set of representative questions, including empty and misleading cases. Test the complete browser workflow before considering optional synthesis. Any later generated answer must distinguish retrieval from entailment, cite exact source spans, preserve attribution, abstain when evidence is insufficient and require an explicit privacy/rights decision before sending local source text to a model.
