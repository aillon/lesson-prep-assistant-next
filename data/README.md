# data/chunks.json: where it came from

**What it is:** 129 curriculum chunks for Grade 6, Unit 2 (Introducing Ratios), one per lesson section, with id, grade, unit, lesson, lesson title, section, URL and text. Keys are snake_case because the file was written by a Python program; `src/lib/domain` maps them to the camelCase `Chunk` type.

**Source content:** Open Up Resources 6-8 Math, 2nd Edition, public English student pages only, from `https://access.openupresources.org/curricula/our6-8math/en/grade-6/unit-2/`. Fetched 2026-12-11.

**How it was made:** by the content loader in the Python prototype, `aillon/lesson-prep-assistant` (slice 1, commit `520bc37`; unchanged through `e26f498`). From that repo's `backend/` folder:

```bash
uv run python -m ingestion.run --units ../content/units.yaml
```

The loader fetches each lesson page (1 request per second, no redirects followed), keeps the curriculum sections (learning targets, activities, lesson summary, glossary, practice problems), skips assessments, and writes one chunk per section. The rules behind it are DECISIONS.md D24 to D34.

**Checked:** Lesson 3's chunks were compared by hand with the live page (section count and text matched). The same file is committed in the Python repo as `backend/tests/fixtures/unit-2-chunks.json`.

**Fingerprint:** SHA-256 `943a936e6769430f75c6d0dc426a873e3a79c2a9230e69050008adcd1fdcb615`. Run `shasum -a 256 data/chunks.json` to confirm the file has not changed.

**To refresh it:** run the Python loader again and copy its output here, or build the TypeScript loader (BUILD_PLAN.md slice 6). If the content changes, bump `CONTENT_VERSION` so cached answers from the old content are not reused.

**License:** Open Up Resources 6-8 Math, 1st and 2nd Editions, © Open Up Resources, licensed under CC BY 4.0, based on IM 6-8 Math authored by Illustrative Mathematics. Download at openupresources.org.
