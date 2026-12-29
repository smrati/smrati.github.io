# LangChain / LangGraph Tutorial Conventions

**Scope:** These conventions apply only to the LangChain and LangGraph course tutorials
(`src/content/docs/langchain/` and `src/content/docs/langgraph/`). They do not apply to the
other sections of the site (Python, ML, LLMs, RAG, system design, Kubernetes, Helm, etc.),
which have their own style.

They reflect the rewritten/new LangChain lessons (`04-output-parsers.md`, `05-structured-output.md`,
`10-tools.md`, `invoke-batch-stream.md`, `langchain-runnables.md`) and replace the older
pattern of referencing external `course/...` scripts. The shared setup, `.env` and model
conventions assume the OpenAI-compatible `LAB_LLM_*` configuration used by these courses.

## 1. File location and frontmatter

- Put the page in `src/content/docs/langchain/<name>.md`.
- **Overwrite** the existing tutorial for a topic rather than creating a duplicate; keep its slug/URL.
- Keep the existing `sidebar.order` for the topic. Current orders:

  | Order | Page |
  | --- | --- |
  | 2 | `langchain-quick-start.md` |
  | 3 | `01-models.md` |
  | 4 | `02-messages.md` |
  | 5 | `03-prompts.md` |
  | 6 | `04-output-parsers.md` |
  | 7 | `05-structured-output.md` |
  | 8 | `langchain-runnables.md`, `invoke-batch-stream.md` |
  | 9+ | `06-documents-and-chunking.md` onward, incrementing in course order |

- Frontmatter format:

  ```yaml
  ---
  title: "LangChain: <Topic>"        # or the existing title, e.g. "LangChain Runnables"
  description: "<one-line summary>"
  date: 2026-12-29                  # update when the page is rewritten
  sidebar:
    order: <number>
  ---
  ```

- Page header structure:

  ```markdown
  # LangChain: <Topic>

  > **Audience:** Anyone who ...

  Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

  <one-paragraph overview>

  ---

  ## Table of Contents

  1. [Section](#1-section)
  ...
  ```

- TOC anchor links must match the headings.

## 2. Setup section

Every tutorial includes a setup section near the top:

- **Prerequisites:** Python 3.10+, `uv`, an OpenAI-compatible API endpoint/key (note if the first sections do not need the key).
- **Install:**

  ```bash
  uv init <project>
  cd <project>
  uv add python-dotenv langchain-openai langchain pydantic
  ```

  (Adjust dependencies: add `langchain`, `langchain-core`, etc. as needed; use `langchain-core` for Runnables-only lessons, add `langchain-openai` when calling models.)

- **`.env` template** using the standard names — placeholder key only:

  ```bash
  LAB_LLM_BASE_URL=https://api.minimax.io/v1
  LAB_LLM_API_KEY=your-key-here
  LAB_LLM_MODEL=MiniMax-M3.1-Flash
  ```

- **Shared model setup** (shown once in setup, and repeated inside every full runnable script):

  ```python
  model = ChatOpenAI(
      base_url=os.environ["LAB_LLM_BASE_URL"],
      api_key=os.environ["LAB_LLM_API_KEY"],
      model=os.environ["LAB_LLM_MODEL"],
  )
  ```

- Add `:::caution` never to commit `.env`, and a `:::note` that model wording/chunking/order can vary between runs.

## 3. Focus snippets and full runnable scripts

Each lesson has **two clearly separated layers**, so the concept stays visible while the code stays reproducible.

### 3.1 Focus snippet — the main reading path

- Start each lesson with a short snippet (aim for **≤15 lines**) containing only the lines that demonstrate the concept.
- The focus snippet may omit imports, `load_dotenv()`, model creation, helper data, `print`s, and `assert`s unless one of those is the point. It may assume the shared setup from section 2 and helpers shown in the full script.
- Keep the snippet syntactically valid Python and avoid `...` placeholders; use real names from the script (for example `model` or `ORDERS`) and mention the assumption in the prose or caption.
- Label it clearly as an excerpt from the runnable script, e.g. `06_tool_runtime.py` — focus on how `ToolRuntime` is injected:

  ````markdown
  `06_tool_runtime.py` — focus on how `ToolRuntime` is injected:

  ```python
  @tool
  def get_my_order(runtime: ToolRuntime[UserContext]) -> str:
      """Get the current user's latest order status."""
      return ORDERS[runtime.context.user_id]
  ```
  ````

- **One concept per snippet.** If a second example teaches a different point (e.g. multi-turn `invoke` alongside single-message `invoke`), split it into its own lesson or leave it out.
- Strip incidental domain complexity: tiny mock data, simple values, no invented classes or realistic pipelines unless the lesson is about them.

### 3.2 Full runnable script — collapsed in the same section

- Every lesson must still have a **complete, independently runnable script**: imports, `load_dotenv()`, model setup (when needed), helpers, `print`s, `assert`s.
- Keep it in a collapsible block in the **same section**, after the focus snippet, expected output, and "What to notice":

  ````markdown
  <details>
  <summary>Full runnable script: <code>01_define_tool.py</code></summary>

  ```python
  # ...complete script...
  ```

  </details>
  ````

- No `_common` imports, no references to `course/...` files, no missing helpers. Only the setup template and focus snippets may be non-runnable in isolation.
- Aim for **≤60 lines** per full script. If it is longer, look for boilerplate, extra examples, or incidental domain logic to remove.
- Put the **expected output** in a fenced `text` block before the collapsible full script, captioned with the run command, e.g. `Expected output (uv run 01_define_tool.py, full script below):`. It must be captured from an actual local run of that exact full script.
- Where output is non-deterministic (model wording, stream chunk boundaries/counts, `batch_as_completed` order, token usage), say so explicitly in the expected-output caption and assert only stable facts.
- Include `assert` lines in the full script (either live or commented as `# assert ...`) so readers can verify programmatically.
- Keep example code simple and focused on the concept (tiny arithmetic, weather, France facts, mock order lookup, tiny doc sets). Prefer `os.environ["..."]` over `os.getenv(...)` where missing config should fail loudly.

## 4. Explanation style

- Section order: focus snippet → expected output (from the full script) → **"What to notice"** bullet list → collapsible full runnable script.
- Use **comparison tables** for contrasting approaches (`invoke` vs `batch` vs `stream`, parser types, `@tool` vs `StructuredTool`, `RunnableParallel` vs `batch()`).
- Use Starlight/docusaurus-style admonitions already supported by the site: `:::note`, `:::caution`.
- Use `<details><summary>Answers</summary>...</details>` for knowledge-check answers.
- Practice/checkpoint tasks are optional; give expected results, and do not include unverified code snippets.
- Link to related lessons with absolute site paths, e.g. `/langchain/05-structured-output/`.
- For behavior that depends on provider/version, check the LangChain docs MCP server and cite the relevant docs page.
- End with a **"What to take away"** bullet summary.

## 5. Security

- Never expose a real API key, endpoint secret, or private URL.
- Only the placeholder `LAB_LLM_API_KEY=your-key-here` may appear in the article; scripts read credentials from `.env` at runtime.
- Before finishing, grep the written file for `sk-` and the real key value to confirm no leak:
  `grep -nE 'sk-|LAB_LLM_API_KEY=' <file>` should show only `your-key-here`.
- Do not paste secrets into expected-output blocks.

## 6. Verification workflow

1. Write each full runnable script as a temp script in the shared verification project `/Volumes/my_slow_dis/learning/manifold_agent_course` (it has `.env` and the course dependencies) and run it with `uv run` from that directory.
   - If a required dependency is missing, do not silently install it or change the project's dependencies. Ask the user for approval to install the package, explaining which package is needed and why, and wait for their confirmation.
2. Paste the real captured output into the tutorial.
3. After writing the markdown, **extract the complete scripts from the `<details>` blocks in the final markdown** and re-run them to confirm they pass and match the expected outputs (a small regex extraction script works well). Focus snippets are explanatory excerpts and are not run standalone, though they should be syntactically valid Python.
4. Delete temporary verification scripts.
5. Grep for leaked keys.
6. Run the site build and confirm success:

   ```bash
   cd /Volumes/my_slow_dis/learning/smrati.github.io
   npm run build
   ```

7. Confirm TOC anchors match headings and the page count/build output includes the page.

## 7. Quick checklist for a new/rewritten tutorial

- [ ] Overwrote the right `src/content/docs/langchain/<name>.md` and kept `sidebar.order`
- [ ] Updated `date` in frontmatter
- [ ] Header blockquote + course map link + focus-snippet/full-script statement
- [ ] Table of contents with valid anchors
- [ ] Setup: prerequisites, `uv add`, `.env` placeholder, `ChatOpenAI` snippet, safety caution
- [ ] Each lesson has a short focus snippet (≤15 lines, one concept) with assumptions clear
- [ ] Each lesson has captured expected output, "what to notice", and a collapsible full runnable script in the same section
- [ ] Full scripts are complete, lean (aim ≤60 lines), and strip incidental domain complexity
- [ ] Non-deterministic parts called out; deterministic asserts present in full scripts
- [ ] No `_common` / `course/` references
- [ ] No real key anywhere; grep confirms only `your-key-here`
- [ ] Full scripts extracted from `<details>` re-run and match
- [ ] Temp scripts removed
- [ ] `npm run build` passes
