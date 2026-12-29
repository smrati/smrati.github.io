# A2A Tutorial Conventions

**Scope:** These conventions apply only to the A2A Protocol course tutorials under
`src/content/docs/a2a/`. They do not apply to the other sections of the site (LangChain,
LangGraph, FastMCP, Python, ML, LLMs, RAG, system design, Kubernetes, Helm, etc.),
which have their own conventions.

They follow the same teaching pattern as the LangChain, LangGraph and FastMCP courses: every
lesson shows a short focus snippet, captures real expected output, and keeps the complete
verified script in a collapsible block in the same section. The shared setup, `.env` and model
conventions use the same OpenAI-compatible `LAB_LLM_*` configuration as the other courses.

A2A APIs change quickly and the current protocol is v1.0 with breaking changes from older
v0.3 tutorials. Every API must be checked against the installed `a2a-sdk` version in the shared
verification project and the official A2A documentation before it appears in a tutorial.

## 1. File location and frontmatter

- Put pages in `src/content/docs/a2a/<name>.md`.
- **Overwrite** an existing tutorial for a topic rather than creating a duplicate; keep its slug/URL.
- Keep existing `sidebar.order` values. If the course map exists, it uses order `1`; assign new
  lessons sequential orders starting at `2` in reading order. Record the current table here:

  | Order | Page |
  | --- | --- |
  | 1 | `00-course-map.md` |
  | 2+ | lessons in reading order |

- Frontmatter format:

  ```yaml
  ---
  title: "A2A: <Topic>"             # or the existing title
  description: "<one-line summary>"
  date: 2026-12-29                  # update when the page is rewritten
  sidebar:
    order: <number>
  ---
  ```

- Page header structure:

  ```markdown
  # A2A: <Topic>

  > **Audience:** Anyone who ...

  Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

  <one-paragraph overview>

  ---

  ## Table of Contents

  1. [Section](#1-section)
  ...
  ```

- TOC anchor links must match the headings.

## 2. Setup section

Every tutorial includes a setup section near the top:

- **Prerequisites:** Python 3.10+ (adjust if the installed A2A SDK release requires newer), `uv`,
  and an OpenAI-compatible API endpoint/key only when the lesson calls a model. State clearly
  when no API key is needed.
- **Install:**

  ```bash
  uv init <project>
  cd <project>
  uv add "a2a-sdk[all]"
  ```

  Add only the dependencies the lesson actually uses (for example `python-dotenv` and
  `langchain-openai`/`langchain`/`langgraph` when a lesson integrates the shared LLM or an
  agent; `fastmcp` when a lesson uses MCP tools). Pin or mention the A2A SDK version only if
  behavior depends on it.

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

- Add `:::caution` never to commit `.env`, and a `:::note` that model wording, agent
  delegation, task IDs, timestamps or other non-deterministic output can vary between runs.
  Also explain any server/transport assumption the lesson relies on (for example localhost
  port, streaming vs non-streaming, task store backend).
- Explain that a real A2A **server and client are separate services/processes and often separate
  projects**. For runnable tutorials, each normal lesson uses two files in the same demo project
  — `NN_topic_server.py` and `NN_topic_client.py` — so the reader can run them in separate
  terminals without creating two `uv` projects. In production the server can be deployed
  independently and the client can live in another repo.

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
  the script (for example `agent_card`, `executor`, `client`, `task`) and mention assumptions in
  the prose or caption.
- Label it clearly as an excerpt from the runnable script and which file it belongs to, e.g.:

  ````markdown
  `03_first_server_server.py` — focus on the Agent Skill that advertises the agent's capability:

  ```python
  skill = AgentSkill(
      id="echo",
      name="Echo",
      description="Echo the user's text.",
      input_modes=["text/plain"],
      output_modes=["text/plain"],
      tags=["demo"],
  )
  ```
  ````

- **One concept per snippet.** If a second example teaches a different point (for example
  streaming alongside push notifications), split it into its own lesson or leave it out.
- Strip incidental domain complexity: tiny mock data, simple values, no invented services or
  realistic pipelines unless the lesson is about them.

### 3.2 Full runnable scripts — collapsed in the same section

- **Normal lessons separate server and client into two files**, each a complete, independently
  runnable script:
  - `NN_topic_server.py` — imports, Agent Card/skills, `AgentExecutor`, request handler/task
    store, ASGI app/route setup, and a real `uvicorn` entrypoint reading `PORT` (default `8000`,
    binding `127.0.0.1`).
  - `NN_topic_client.py` — imports, `A2ACardResolver`/`create_client` against
    `A2A_BASE_URL` (default `http://127.0.0.1:<PORT>`), calls, `print`s and `assert`s. It must
    exit cleanly.
- Keep each file in its own collapsible block in the **same section**, after the focus snippet,
  expected output, and "What to notice":

  ````markdown
  <details>
  <summary>Full runnable script: <code>01_example_server.py</code></summary>

  ```python
  # ...complete server script...
  ```

  </details>

  <details>
  <summary>Full runnable script: <code>01_example_client.py</code></summary>

  ```python
  # ...complete client script...
  ```

  </details>
  ````

- **Testing lessons are the exception.** `11-testing-and-observability.md` is about testing
  patterns; in-process `httpx.ASGITransport`/contract tests are allowed there when explicitly
  labeled as tests. Include at least one real server-process smoke test with separate
  server/client files where practical. In-process app+client scripts in normal usage lessons are
  not allowed as the primary example.
- **Protocol/model-only lessons** that only construct or inspect A2A types (messages, parts,
  artifacts, cards, etc., with no server/client pair) may remain single-file.
- Every code block in a tutorial must be either a focus snippet or a full runnable script.
  Do not leave stray, partial, or unverified code snippets anywhere in a page (including
  practice/checkpoint tasks).
- No shared `_common` modules, no references to external `course/...` files, and no missing
  helpers. Only the setup template and focus snippets may be non-runnable in isolation.
- Aim for **≤60 lines** per full script (server and client each). If longer, look for boilerplate,
  extra examples, or incidental domain logic to remove.
- Put the **expected output** in a fenced `text` block before the collapsible full scripts,
  captioned with the run order, e.g. `Expected output (terminal 1: uv run 01_server.py; terminal 2: uv run 01_client.py — full scripts below):`.
  It must be captured from an actual paired local run of those exact scripts. Suppress or
  normalize startup noise; label server/client lines if both are shown.
- Where output is non-deterministic (model wording, task IDs, timestamps, stream timing, event
  ordering), say so explicitly in the expected-output caption and assert only stable facts.
- Include `assert` lines in the client script (and server-side asserts where useful) so readers
  can verify programmatically.
- Keep example code simple and focused on the concept (tiny arithmetic, weather, mock notes,
  mock order lookup). Prefer `os.environ["..."]` over `os.getenv(...)` where missing config
  should fail loudly.

### 3.3 A2A-specific code rules

- Verify against the installed `a2a-sdk` (currently 1.4.1) and current A2A v1.0 docs. Avoid
  old v0.3 method names (`message/send`, `tasks/get`, `tasks/cancel`, etc.) unless a lesson is
  explicitly explaining migration.
- Use explicit typed A2A objects (`AgentCard`, `AgentSkill`, `Message`, `Part`, `Artifact`,
  `Task`, `TaskStatus`) and the SDK's helper/client APIs rather than hand-rolled JSON-RPC
  envelopes unless the lesson is about the wire format.
- Server scripts are real entrypoints and are expected to block while serving (typically
  `uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))`). Client scripts
  must exit cleanly and connect over `A2A_BASE_URL` (default `http://127.0.0.1:<PORT>`); never
  import the server app into a normal client script or use `httpx.ASGITransport` there.
- Verification starts the server on a free localhost port, polls readiness (Agent Card endpoint
  or health route), runs the client with `A2A_BASE_URL`, then terminates the server in `finally`.
  Testing-lesson ASGI tests may use in-process transport and must be labeled as tests.
- Never print random task IDs, context IDs, timestamps, or generated event IDs in expected
  output unless normalized or explicitly captioned as varying. Assert stable fields and IDs
  are present.
- Agent Cards must use local/example endpoints and placeholder security values. Do not expose
  real API keys, OAuth secrets, private URLs, or internal hostnames.
- For LLM-backed examples, use the same `LAB_LLM_*` endpoint as the rest of the course and
  assert only stable facts (message role/part text, artifact presence, task state).
- Treat remote agent responses and artifacts as untrusted input. Explain validation and
  authorization boundaries; do not trust model-supplied identity fields.
- Keep A2A and MCP boundaries clear: A2A connects agents; MCP/FastMCP exposes tools and
  resources to an agent.

## 4. Explanation style

- Section order: focus snippet → expected output (from the full script) → **"What to notice"**
  bullet list → collapsible full runnable script.
- Use **comparison tables** for contrasting approaches (A2A vs MCP, sync Message vs Task,
  streaming vs push notifications, v0.3 vs v1.0 changes, different auth schemes).
- Use Starlight/docusaurus-style admonitions already supported by the site: `:::note`, `:::caution`.
- Use `<details><summary>Answers</summary>...</details>` for knowledge-check answers.
- Practice/checkpoint tasks are optional; give expected results, and do not include unverified
  code snippets.
- Link to related lessons with absolute site paths, e.g. `/a2a/04-a2a-client-and-tasks/` and
  `/fastmcp/` or `/langgraph/` where relevant.
- For API behavior that depends on SDK/spec version, check the official A2A documentation and
  the installed `a2a-sdk` version, and cite the relevant A2A docs page.
- End with a **"What to take away"** bullet summary.

## 5. Security

- Never expose a real API key, endpoint secret, auth token, or private URL.
- Only the placeholder `LAB_LLM_API_KEY=your-key-here` may appear in an article; scripts read
  credentials from `.env` at runtime.
- Before finishing, grep the written file for `sk-` and any real key value to confirm no leak:
  `grep -nE 'sk-|LAB_LLM_API_KEY=' <file>` should show only `your-key-here`.
- Do not paste secrets into expected-output blocks, Agent Cards, task metadata, or artifact
  content.
- Do not build examples that print environment variables, credentials, filesystem secrets, or
  internal URLs through messages, artifacts, errors, or logs. Validate remote inputs before
  passing them to files, shells, databases, or network calls.

## 6. Verification workflow

1. Write each full runnable script as a temp file in the shared verification project
   `/Volumes/my_slow_dis/learning/manifold_agent_course` (it has `.env`, the
   LangChain/LangGraph/FastMCP dependencies, and `a2a-sdk[all]`) and run it with `uv run` from
   that directory. Do not write tutorial code from memory or guess A2A SDK APIs; verify the exact
   code in this project before placing it in a page.
   - If a required dependency is missing, do not silently install it or change the project's
     dependencies. Ask the user for approval to install the package, explaining which package
     is needed and why, and wait for their confirmation.
   - A2A examples can use the same `.env` / `LAB_LLM_*` model endpoint for any LLM-backed
     verification.
2. Verify paired scripts as real processes: pick a free localhost port, start `*_server.py` with
   `PORT=<free>`, poll `/.well-known/agent-card.json` (or health route) until ready, run
   `*_client.py` with `A2A_BASE_URL=http://127.0.0.1:<port>`, capture stdout, then terminate the
   server in `finally`. Testing-lesson in-process ASGI scripts can run directly but must be
   clearly tests.
3. Paste the real captured output into the tutorial.
4. After writing the markdown, **extract the complete scripts from the `<details>` blocks in the
   final markdown** (using their filenames) and re-run them to confirm they pass and match the
   expected outputs. Focus snippets are explanatory excerpts and are not run standalone, though
   they should be syntactically valid Python.
5. Delete temporary verification scripts and stop any local test servers.
6. Grep for leaked keys.
7. Run the site build and confirm success:

   ```bash
   cd /Volumes/my_slow_dis/learning/smrati.github.io
   npm run build
   ```

8. Confirm TOC anchors match headings and the page count/build output includes the page.

## 7. Quick checklist for a new/rewritten tutorial

- [ ] Page is in `src/content/docs/a2a/<name>.md` and keeps the right `sidebar.order`
- [ ] Updated `date` in frontmatter
- [ ] Header blockquote + course map link + focus-snippet/full-script statement
- [ ] Table of contents with valid anchors
- [ ] Setup: prerequisites, `uv add`, note about API key needs, `.env` placeholder when used,
      shared model setup when used, safety caution
- [ ] Each lesson has a short focus snippet (≤15 lines, one concept) with file label and assumptions clear
- [ ] Normal lessons use separate `*_server.py` and `*_client.py` full scripts; client connects via real HTTP transport
- [ ] Testing lesson ASGI tests are clearly labeled; include a real server-process smoke test
- [ ] Each lesson has captured expected output (with run order), "what to notice", and collapsible
      full runnable scripts in the same section
- [ ] Full scripts are complete, lean (aim ≤60 lines each), and strip incidental domain complexity
- [ ] Server scripts read `PORT` and bind localhost; client scripts read `A2A_BASE_URL` and exit cleanly
- [ ] A2A APIs verified against the installed SDK version and official docs (v1.0 conventions)
- [ ] Non-deterministic parts called out; random IDs/timestamps not printed; deterministic asserts
      present in client/full scripts
- [ ] No shared helper modules or external `course/...` references
- [ ] Every code block is a focus snippet or full runnable script; no stray unverified snippets
- [ ] No real key anywhere; grep confirms only `your-key-here`
- [ ] Extracted paired server/client scripts re-run as real processes and match
- [ ] No secrets leaked through messages, artifacts, Agent Cards, or logs
- [ ] Temp scripts and servers cleaned up
- [ ] `npm run build` passes
