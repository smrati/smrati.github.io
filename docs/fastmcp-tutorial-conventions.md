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
- Explain that a real MCP **server and client are separate processes and usually separate projects**.
  For runnable tutorials, each normal lesson uses two files in the same demo project —
  `NN_topic_server.py` and `NN_topic_client.py` — so the reader can run them in separate terminals
  without creating two `uv` projects. In production the server can be packaged and deployed
  independently (stdio executable or HTTP service) and the client can live in another repo.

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
- Label it clearly as an excerpt from the runnable script and which file it belongs to, e.g.:

  ````markdown
  `01_first_tool_server.py` — focus on defining a tool with a typed input and docstring:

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

### 3.2 Full runnable scripts — collapsed in the same section

- **Normal lessons separate server and client into two files**, each a complete, independently
  runnable script:
  - `NN_topic_server.py` — imports, `FastMCP(...)`, tools/resources/prompts, and a real entrypoint
    (`if __name__ == "__main__": mcp.run(...)`).
  - `NN_topic_client.py` — imports, client connection over a real transport (stdio or HTTP),
    calls, `print`s and `assert`s. It must exit cleanly.
- Keep each file in its own collapsible block in the **same section**, after the focus snippet,
  expected output, and "What to notice":

  ````markdown
  <details>
  <summary>Full runnable script: <code>01_first_tool_server.py</code></summary>

  ```python
  # ...complete server script...
  ```

  </details>

  <details>
  <summary>Full runnable script: <code>01_first_tool_client.py</code></summary>

  ```python
  # ...complete client script...
  ```

  </details>
  ````

- **Testing lessons are the exception.** `07-testing-mcp-servers.md` is about testing patterns;
  in-process `Client(mcp)` tests are allowed there when explicitly labeled as unit/in-process
  tests. Include at least one real stdio or HTTP process smoke test with separate server/client
  files where practical. `Client(mcp)` in a normal usage lesson is not allowed as the primary
  client example.
- **Protocol/model-only lessons** that only construct or inspect schemas/messages (no server/client
  pair) may remain single-file.
- Every code block in a tutorial must be either a focus snippet or a full runnable script.
  Do not leave stray, partial, or unverified code snippets anywhere in a page (including
  practice/checkpoint tasks).
- No shared `_common` modules, no references to external `course/...` files, and no missing
  helpers. Only the setup template and focus snippets may be non-runnable in isolation.
- Aim for **≤60 lines** per full script (server and client each). If longer, look for boilerplate,
  extra examples, or incidental domain logic to remove.
- Put the **expected output** in a fenced `text` block before the collapsible full scripts,
  captioned with the exact run order:
  - **stdio:** `Expected output (uv run 01_first_tool_client.py — starts the server automatically; full scripts below):`
  - **HTTP:** `Expected output (terminal 1: uv run 01_server.py; terminal 2: uv run 01_client.py — full scripts below):`
  Label which lines come from server/client only when relevant; startup noise should be
  suppressed or normalized. Output must be captured from an actual paired local run of those
  exact scripts.
- Where output is non-deterministic (model wording, tool-call order, stream timing, IDs, or
  runtime metadata), say so explicitly in the expected-output caption and assert only stable
  facts.
- Include `assert` lines in the client script (and server-side asserts where useful) so readers
  can verify programmatically.
- Keep example code simple and focused on the concept (tiny arithmetic, weather, mock notes,
  mock order lookup). Prefer `os.environ["..."]` over `os.getenv(...)` where missing config
  should fail loudly.

### 3.3 FastMCP-specific code rules

- Define the server with a clear name (`FastMCP("...")`) and keep the server object name
  consistent, e.g. `mcp`.
- Use FastMCP decorators (`@mcp.tool`, `@mcp.resource`, `@mcp.prompt`) with explicit type hints
  and docstrings. Docstrings and parameter names are part of the schema the model sees — write
  them for the model, not just for humans.
- Server scripts are real entrypoints and are expected to block while serving: use
  `if __name__ == "__main__": mcp.run(...)`. For HTTP, read the port from `PORT` (default `8000`)
  and bind `127.0.0.1`; for stdio, run `mcp.run(transport="stdio")`. Disable banners/noisy logs
  when they would pollute expected output (`show_banner=False` where supported).
- Client scripts must connect over a real transport:
  - **stdio:** `PythonStdioTransport(script_path=Path(__file__).with_name("..._server.py"), ...)`
    or `StdioTransport(...)`, with the server launched automatically by the client; no separate
    server command needed by the reader.
  - **HTTP:** connect to `os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")`
    (or a clearly documented env var), and never assume an in-process server object.
- A client script must exit cleanly. A server script is allowed to be long-running and is
  terminated by the reader/verification harness after the client completes.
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

1. Write each full runnable script as a temp file in the shared verification project
   `/Volumes/my_slow_dis/learning/manifold_agent_course` (it has `.env`, the
   LangChain/LangGraph dependencies, and `fastmcp` with the `tasks` extra) and run it with `uv run` from that directory.
   Do not write tutorial code from memory or guess FastMCP APIs; verify the exact code in this
   project before placing it in a page.
   - If a required dependency is missing, do not silently install it or change the project's
     dependencies. Ask the user for approval to install the package, explaining which package
     is needed and why, and wait for their confirmation.
   - FastMCP examples can use the same `.env` / `LAB_LLM_*` model endpoint for any LLM-backed
     verification.
2. Verify paired scripts as real processes:
   - **stdio:** run the client script (`uv run ..._client.py`); it spawns the server by path.
   - **HTTP:** pick a free localhost port, start the server script with `PORT=<free>` in a
     subprocess, poll until reachable, run the client with `MCP_URL=http://127.0.0.1:<port>/mcp`,
     capture stdout, then terminate the server in `finally` and wait for exit.
   - Testing-lesson in-process scripts can be run directly, but their test status must be clear.
3. Paste the real captured output into the tutorial.
4. After writing the markdown, **extract the complete scripts from the `<details>` blocks in the
   final markdown** (using their filenames) and re-run them to confirm they pass and match the
   expected outputs. Focus snippets are explanatory excerpts and are not run standalone, though
   they should be syntactically valid Python.
5. Delete temporary verification scripts and ensure no server processes or ports remain.
6. Grep for leaked keys.
7. Run the site build and confirm success:

   ```bash
   cd /Volumes/my_slow_dis/learning/smrati.github.io
   npm run build
   ```

8. Confirm TOC anchors match headings and the page count/build output includes the page.

## 7. Quick checklist for a new/rewritten tutorial

- [ ] Page is in `src/content/docs/fastmcp/<name>.md` and keeps the right `sidebar.order`
- [ ] Updated `date` in frontmatter
- [ ] Header blockquote + course map link + focus-snippet/full-script statement
- [ ] Table of contents with valid anchors
- [ ] Setup: prerequisites, `uv add`, note about API key needs, `.env` placeholder when used,
      shared model setup when used, safety caution
- [ ] Each lesson has a short focus snippet (≤15 lines, one concept) with file label and assumptions clear
- [ ] Normal lessons use separate `*_server.py` and `*_client.py` full scripts; client uses a real transport, not in-process `Client(mcp)`
- [ ] Testing lesson in-process tests are clearly labeled; include a real process smoke test
- [ ] Each lesson has captured expected output (with run order), "what to notice", and collapsible
      full runnable scripts in the same section
- [ ] Full scripts are complete, lean (aim ≤60 lines each), and strip incidental domain complexity
- [ ] Server scripts are real entrypoints with `PORT`/stdio configuration; client scripts exit cleanly
- [ ] FastMCP APIs verified against the installed version and FastMCP docs MCP server
- [ ] Non-deterministic parts called out; deterministic asserts present in client/full scripts
- [ ] No shared helper modules or external `course/...` references
- [ ] No real key anywhere; grep confirms only `your-key-here`
- [ ] Extracted paired server/client scripts re-run as real processes and match
- [ ] Temp scripts and server processes removed
- [ ] `npm run build` passes
