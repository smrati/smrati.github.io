# FastMCP Tutorial Conventions

**Scope:** These conventions apply only to the FastMCP course tutorials under
`src/content/docs/fastmcp/`. They do not apply to the other sections of the site
(LangChain, LangGraph, Python, ML, LLMs, RAG, system design, Kubernetes, Helm, etc.),
which have their own conventions.

They follow the same teaching pattern as the LangChain and LangGraph courses: every lesson
shows a short focus snippet, captures real expected output, and keeps the complete verified
script in a collapsible block in the same section. The shared setup, `.env` and model
conventions use the same OpenAI-compatible `LAB_LLM_*` configuration as the other courses.
FastMCP-specific APIs must be checked against the installed `fastmcp` version in the shared
verification project and the FastMCP documentation MCP server.

## 1. File location and frontmatter

- Put pages in `src/content/docs/fastmcp/<name>.md`.
- **Overwrite** an existing tutorial for a topic rather than creating a duplicate; keep its slug/URL.
- Keep existing `sidebar.order` values. If the course map exists, it uses order `1`; assign new
  lessons sequential orders starting at `2` in reading order. Record the current table here:

  | Order | Page |
  | --- | --- |
  | 1 | `00-course-map.md` (course map, when created) |
  | 2+ | lessons in reading order |

- Frontmatter format:

  ```yaml
  ---
  title: "FastMCP: <Topic>"        # or the existing title
  description: "<one-line summary>"
  date: 2026-12-29                 # update when the page is rewritten
  sidebar:
    order: <number>
  ---
  ```

- Page header structure:

  ```markdown
  # FastMCP: <Topic>

  > **Audience:** Anyone who ...

  Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

  <one-paragraph overview>

  ---

  ## Table of Contents

  1. [Section](#1-section)
  ...
  ```

- TOC anchor links must match the headings.

## 2. Setup section

Every tutorial includes a setup section near the top:

- **Prerequisites:** Python 3.10+ (adjust if the installed FastMCP release requires newer), `uv`,
  and an OpenAI-compatible API endpoint/key only when the lesson calls a model. State clearly
  when no API key is needed.
- **Install:**

  ```bash
  uv init <project>
  cd <project>
  uv add fastmcp
  ```

  Add only the dependencies the lesson actually uses (for example `python-dotenv` and
  `langchain-openai` when a lesson calls the shared LLM endpoint; `"fastmcp[tasks]"` for
  background tasks; `pytest` only if a lesson tests a server). Pin or mention the FastMCP
  version only if behavior depends on it.

- **`.env` template** when a model/LLM is used — standard names, placeholder key only:

  ```bash
  LAB_LLM_BASE_URL=https://api.minimax.io/v1
  LAB_LLM_API_KEY=your-key-here
  LAB_LLM_MODEL=MiniMax-M3.1-Flash
  ```

- **Shared model setup** when the lesson uses `ChatOpenAI` (repeat it inside every full script):

  ```python
  model = ChatOpenAI(
      base_url=os.environ["LAB_LLM_BASE_URL"],
      api_key=os.environ["LAB_LLM_API_KEY"],
      model=os.environ["LAB_LLM_MODEL"],
  )
  ```

  If a lesson uses another LLM client, read the same `LAB_LLM_*` variables and show its exact
  setup in the full script.

- Add `:::caution` never to commit `.env`, and a `:::note` that model wording, tool-call order,
  or other non-deterministic output can vary between runs. Also explain any FastMCP runtime
  assumption the lesson relies on (for example `stdio` vs HTTP transport, or that a client
  launches the server in its own environment).

## 3. Focus snippets and full runnable scripts

Each lesson has **two clearly separated layers**, so the concept stays visible while the code
stays reproducible.

### 3.1 Focus snippet — the main reading path

- Start each lesson with a short snippet (aim for **≤15 lines**) containing only the lines that
  demonstrate the concept.
- The focus snippet may omit imports, server/client setup, helper data, `print`s and `assert`s
  unless one of those is the point. It may assume the shared setup from section 2 and helpers
  shown in the full script.
- Keep the snippet syntactically valid Python and avoid `...` placeholders; use real names from
  the script (for example `mcp`, `client`, `State`, or `model`) and mention assumptions in the
  prose or caption.
- Label it clearly as an excerpt from the runnable script, e.g.:

  ````markdown
  `01_first_tool.py` — focus on defining a tool with a typed input and docstring:

  ```python
  @mcp.tool
  def add(a: int, b: int) -> int:
      """Add two integers."""
      return a + b
  ```
  ````

- **One concept per snippet.** If a second example teaches a different point (for example a
  resource alongside a tool), split it into its own lesson or leave it out.
- Strip incidental domain complexity: tiny mock data, simple values, no invented services or
  realistic pipelines unless the lesson is about them.

### 3.2 Full runnable script — collapsed in the same section

- Every lesson must still have a **complete, independently runnable script**: imports, server or
  client setup, helpers, `print`s and `assert`s.
- Keep it in a collapsible block in the **same section**, after the focus snippet, expected output,
  and "What to notice":

  ````markdown
  <details>
  <summary>Full runnable script: <code>01_first_tool.py</code></summary>

  ```python
  # ...complete script...
  ```

  </details>
  ````

- Every code block in a tutorial must be either a focus snippet or a full runnable script.
  Do not leave stray, partial, or unverified code snippets anywhere in a page (including
  practice/checkpoint tasks).
- No shared `_common` modules, no references to external `course/...` files, and no missing
  helpers. Only the setup template and focus snippets may be non-runnable in isolation.
- Aim for **≤60 lines** per full script. If it is longer, look for boilerplate, extra examples,
  or incidental domain logic to remove.
- Put the **expected output** in a fenced `text` block before the collapsible full script,
  captioned with the run command, e.g. `Expected output (uv run 01_first_tool.py, full script below):`.
  It must be captured from an actual local run of that exact full script.
- Where output is non-deterministic (model wording, tool-call order, stream timing, IDs, or
  runtime metadata), say so explicitly in the expected-output caption and assert only stable
  facts.
- Include `assert` lines in the full script (either live or commented as `# assert ...`) so
  readers can verify programmatically.
- Keep example code simple and focused on the concept (tiny arithmetic, weather, mock notes,
  mock order lookup). Prefer `os.environ["..."]` over `os.getenv(...)` where missing config
  should fail loudly.

### 3.3 FastMCP-specific code rules

- Define the server with a clear name (`FastMCP("...")`) and keep the server object name
  consistent, e.g. `mcp`.
- Use FastMCP decorators (`@mcp.tool`, `@mcp.resource`, `@mcp.prompt`) with explicit type hints
  and docstrings. Docstrings and parameter names are part of the schema the model sees — write
  them for the model, not just for humans.
- Make full scripts exit cleanly. Avoid leaving a `mcp.run()` server blocking a verification
  script; test server definitions in-process with FastMCP's client/test helpers where possible,
  or use the current FastMCP testing API verified against the installed version.
- If a lesson needs a specific transport (`stdio`, HTTP/streamable HTTP), say so in the caption
  and prose, and keep the local verification path runnable without external infrastructure.
  Mention that MCP clients may launch the server in an isolated environment and therefore need
  its dependencies available (for example via `uv`, `fastmcp install`, or an environment spec).
- For LLM-backed examples, use the same `LAB_LLM_*` endpoint as the rest of the course and
  assert only stable facts (tool call name, validated arguments, deterministic output).
- Treat destructive or privileged tools carefully: show guardrails, validation, or approval in
  the example rather than exposing an unsafe action by default.

## 4. Explanation style

- Section order: focus snippet → expected output (from the full script) → **"What to notice"**
  bullet list → collapsible full runnable script.
- Use **comparison tables** for contrasting approaches (tools vs resources vs prompts, `stdio` vs
  HTTP transport, in-process testing vs real client, different schema/validation approaches).
- Use Starlight/docusaurus-style admonitions already supported by the site: `:::note`, `:::caution`.
- Use `<details><summary>Answers</summary>...</details>` for knowledge-check answers.
- Practice/checkpoint tasks are optional; give expected results, and do not include unverified
  code snippets.
- Link to related lessons with absolute site paths, e.g. `/fastmcp/01-tools/` and
  `/langchain/10-tools/` where relevant.
- For API behavior that depends on FastMCP version, check the FastMCP docs MCP server and the
  installed version in the shared verification project, and cite the relevant FastMCP docs page.
- End with a **"What to take away"** bullet summary.

## 5. Security

- Never expose a real API key, endpoint secret, auth token, or private URL.
- Only the placeholder `LAB_LLM_API_KEY=your-key-here` may appear in an article; scripts read
  credentials from `.env` at runtime.
- Before finishing, grep the written file for `sk-` and any real key value to confirm no leak:
  `grep -nE 'sk-|LAB_LLM_API_KEY=' <file>` should show only `your-key-here`.
- Do not paste secrets into expected-output blocks or tool/resource definitions.
- Do not build examples that print environment variables, credentials, or filesystem secrets
  through tools, resources, prompts, or error messages. Validate tool inputs before passing them
  to files, shells, databases, or network calls.

## 6. Verification workflow

1. Write each full runnable script as a temp script in the shared verification project
   `/Volumes/my_slow_dis/learning/manifold_agent_course` (it has `.env`, the
   LangChain/LangGraph dependencies, and `fastmcp` with the `tasks` extra) and run it with `uv run` from that directory.
   Do not write tutorial code from memory or guess FastMCP APIs; verify the exact code in this
   project before placing it in a page.
   - If a required dependency is missing, do not silently install it or change the project's
     dependencies. Ask the user for approval to install the package, explaining which package
     is needed and why, and wait for their confirmation.
   - FastMCP examples can use the same `.env` / `LAB_LLM_*` model endpoint for any LLM-backed
     verification.
2. Paste the real captured output into the tutorial.
3. After writing the markdown, **extract the complete scripts from the `<details>` blocks in the
   final markdown** and re-run them to confirm they pass and match the expected outputs (a small
   regex extraction script works well). Focus snippets are explanatory excerpts and are not run
   standalone, though they should be syntactically valid Python.
4. Delete temporary verification scripts.
5. Grep for leaked keys.
6. Run the site build and confirm success:

   ```bash
   cd /Volumes/my_slow_dis/learning/smrati.github.io
   npm run build
   ```

7. Confirm TOC anchors match headings and the page count/build output includes the page.

## 7. Quick checklist for a new/rewritten tutorial

- [ ] Page is in `src/content/docs/fastmcp/<name>.md` and keeps the right `sidebar.order`
- [ ] Updated `date` in frontmatter
- [ ] Header blockquote + course map link + focus-snippet/full-script statement
- [ ] Table of contents with valid anchors
- [ ] Setup: prerequisites, `uv add`, note about API key needs, `.env` placeholder when used,
      shared model setup when used, safety caution
- [ ] Each lesson has a short focus snippet (≤15 lines, one concept) with assumptions clear
- [ ] Each lesson has captured expected output, "what to notice", and a collapsible full runnable
      script in the same section
- [ ] Full scripts are complete, lean (aim ≤60 lines), cleanly exiting, and strip incidental
      domain complexity
- [ ] FastMCP APIs verified against the installed version and FastMCP docs MCP server
- [ ] Non-deterministic parts called out; deterministic asserts present in full scripts
- [ ] No shared helper modules or external `course/...` references
- [ ] No real key anywhere; grep confirms only `your-key-here`
- [ ] Full scripts extracted from `<details>` re-run and match
- [ ] No secrets leaked through tools/resources/prompts/output
- [ ] Temp scripts removed
- [ ] `npm run build` passes
