# Document intelligence and ML pilot handover

**Decision:** Keep the existing compiler as the production path and keep its stable passage IDs and source locators. Retain Docling as a candidate specialist PDF tool, not a replacement parser. Pause broad OCR and automatic semantic tagging. Refine the corpus progressively as the knowledge atlas exposes concrete evidence gaps: review the affected passages in small batches, preserve the originals and rights notices, and record proposed corrections and classifications as separate, source-linked annotations. Publish atlas relationships only when reviewed source spans actually support them.

## What was tested

All runs used CPU inference in isolated Ubuntu 24.04 WSL environments. The pilot covered one legacy HTML edition, one structured EPUB, one 21-page digital PDF, and five Sivananda Vani scans. Figures below are sample measurements, not corpus-wide accuracy.

| Technology and configuration | Result and limitation |
|---|---|
| **Docling 2.156.0**, PyTorch 2.15.0+cpu, four threads; native HTML/EPUB backends; standard PDF layout with OCR and table inference disabled. Reference: publisher DOM/EPUB spine or PyMuPDF 2.2 text layer. | HTML: 98.06% reference-token recall vs 97.06% for the compiler, but eight extra hyperlink list rows and fewer exact paragraph blocks (51/70 vs 63/70). EPUB: both 100% token recall; Docling matched 786/1,966 paragraph/blockquote blocks vs 1,966/1,966. PDF: page/box provenance for 222 units, but 39 replacement characters in one block where the compiler and reference had none; 31.92 s, 1,905 MiB peak process RSS. Token overlap and text-layer order are not verified visual fidelity. |
| **Tesseract 5.3.4**, English auto layout (`--psm 3`), English single block (`--psm 6`), and English+Sanskrit auto layout. **RapidOCR 3.10.0 / ONNX Runtime 1.32.0**, bundled models, 2× upscaling and grayscale autocontrast. | Tesseract: 15 passes on five scans in 7.41 s; 189/279 automatic-English tokens scored below 65. RapidOCR: 13.56 s, 608 MiB peak RSS; no shared contiguous four-token sequence with automatic-English Tesseract on any sampled page. No verified error rate, reading order, paragraph fidelity, or Sanskrit accuracy. |
| **`cross-encoder/nli-deberta-v3-small`**, revision `fa2804872c3b4bd748f38c0185cc85775361e735`, Transformers 5.25.1; nine zero-shot roles, four threads, score ≥0.65 and margin ≥0.15. | 128 blocks in 47.02 s; 10/18 synthetic top labels correct, all 18 abstained; abstained on 105/110 real blocks and none of 16 source-tagged headings ranked as heading. No reliable real-corpus accuracy estimate. |
| **Ollama 0.40.19 / `qwen3:4b-instruct`**, CPU only, six threads, 4,096-token context, temperature 0, schema-constrained JSON; optional secondary and uncertain roles. | Original controls: 10/18; descriptive-label retry: 12/18; separate synthetic set: 13/18. All JSON valid, but neither configuration cleared the 14/18 gate; no publisher blocks were classified. Length-matched synthetic timing: 21.47 blocks/min, about 3.2 GiB peak sampled RSS; about 36.3 hours for 46,757 passages if that rate held, excluding adjudication. Not measured on publisher inference. |

## Private artifacts and resume commands

The pilot workspace is separate from Git. Its location and prerequisites are recorded in the operator's local handover; nothing here requires publishing those files. From the **existing private workspace** in Ubuntu WSL (not this repository):

```bash
# Extraction/OCR/NLI: inspect the retained results without recomputing.
bash run-local.sh verify
# Resume the full sample only when intended (refreshes outputs in place).
bash run-local.sh all

# Instruction model: replay or resume the checkpointed synthetic diagnostics.
(cd llm && bash run.sh named)  # exit 3 = gate stopped the publisher run
(cd llm && bash run.sh review && bash run.sh verify)
# Optional synthetic-only timing rerun: (cd llm && bash run.sh timing)
```

Open `results/review.html` for extraction/OCR/NLI and `llm/results/review.html` for LLM controls and the staged manual-review queue. The respective `README.md` files document setup, stage commands, and artifact layout; the `REPORT.md` files contain detailed measurements. Preserve the existing results before a fresh run; the LLM runner reuses fingerprinted checkpoints.

## Revisit when the evidence or hardware improves

- **PDF:** Compare layout-aware output and native text side by side on a rights-cleared, visually checked sample. Keep bounding boxes where useful; reject Unicode and reading-order regressions.
- **Scans:** First hand-transcribe and mark reading order on representative pages. Then compare multilingual OCR/layout models against character and word error rates, paragraph order, and Sanskrit glyph fidelity before scaling.
- **Semantics:** Build a small, balanced, human-labelled set with a held-out edition. Re-test stronger local instruction models or context-aware supervised classifiers with neighboring text and publisher markup. Track per-role precision, abstention, valid output, and reviewer effort; keep suggestions out of published atlas evidence until verified.
