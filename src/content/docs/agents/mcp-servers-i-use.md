---
title: The MCP Servers I Actually Use
description: A tour of the six MCP servers wired into my coding agent - what each one is for, the tools it exposes, and the exact configuration behind them.
date: 2026-12-04
---

# The MCP Servers I Actually Use

> **Audience:** You have connected an MCP server or two to a coding agent and
> want to see a real, working set - what each server is for, which tools it
> exposes, and how the pieces fit together without turning the context window
> into a tool catalog.

MCP servers are cheap to add and expensive to keep. Every server you connect
adds tool schemas to the agent's context and one more moving part to debug, so
the interesting question is not "which servers exist" but "which ones survived
contact with daily work."

I currently run six. Five are read-only documentation servers. The sixth drives
a real browser. Together they expose **39 tools**, and this article is the
reference I wish I had when I started: the endpoint, the purpose, the tool
inventory, and the config - with nothing to leak, because there are no
credentials in it.

---

## Table of Contents

1. [Why I curate instead of collecting](#1-why-i-curate-instead-of-collecting)
2. [How the configuration works](#2-how-the-configuration-works)
3. [The lineup](#3-the-lineup)
4. [The five documentation servers share a shape](#4-the-five-documentation-servers-share-a-shape)
5. [Server by server](#5-server-by-server)
6. [Playwright: the one that is not read-only](#6-playwright-the-one-that-is-not-read-only)
7. [Composing them in Code Mode](#7-composing-them-in-code-mode)
8. [The full config](#8-the-full-config)
9. [Credentials and safety](#9-credentials-and-safety)
10. [What I learned](#10-what-i-learned)

---

## 1. Why I curate instead of collecting

The failure mode with MCP is the same as with browser extensions: install
everything, then wonder why the machine is slow. In an agent, "slow" means
context. Every tool description is tokens the model pays for before it has read
your question, and every extra server is another process or connection that can
fail independently.

My rule is simple: **a server stays if it changes an answer I would otherwise
have guessed wrong.** Documentation servers pass that test because they replace
stale model memory with the current page. The browser server passes it because
some questions can only be answered by looking at a rendered page.

Everything else - issue trackers, chat, cloud consoles - I add per task and
remove afterwards. They are useful, but they are not part of the standing set.

---

## 2. How the configuration works

OpenCode keeps MCP servers under `mcp.servers` in `opencode.jsonc`. There are two
transports:

- **`remote`** - an HTTP endpoint speaking MCP Streamable HTTP. Most documentation
  servers are this.
- **`local`** - a command that OpenCode starts and talks to over stdio. Docker
  images and `npx` packages are this.

With Code Mode enabled (the default), the tools are grouped under the server
name: `tools.<server>.<tool>(...)`. Hyphenated names need bracket access, so
`docs-langchain` becomes `tools["docs-langchain"]`. That detail matters when you
copy an example and it will not parse.

Config is hot-reloaded, so adding a server does not require a restart. The CLI
can do it too, and it is less error-prone than hand-editing:

```sh
opencode mcp add playwright --global -- docker run -i --rm mcp/playwright
opencode mcp list
```

The `-i` in that command is not optional. Without it the container has no open
stdin, and the stdio transport has nothing to read.

---

## 3. The lineup

| Server | Transport | Endpoint or command | Tools |
| --- | --- | --- | ---: |
| `docs-langchain` | remote | `https://docs.langchain.com/mcp` | 3 |
| `reference-langchain` | remote | `https://reference.langchain.com/mcp` | 2 |
| `qdrant-docs` | remote | `https://search.qdrant.tech/mcp` | 5 |
| `agno-docs` | remote | `https://mcp.agno.com` | 3 |
| `fastmcp-docs` | remote | `https://gofastmcp.com/mcp` | 3 |
| `playwright` | local (Docker) | `docker run -i --rm mcp/playwright` | 23 |

Five of these are documentation servers for projects I write about here:
LangChain, Qdrant, Agno, and FastMCP. The sixth is the official Playwright MCP
image.

The asymmetry in tool counts is the first thing worth noticing. The doc servers
are deliberately small - a search tool, a way to read the matched pages, and a
feedback tool. Playwright is the opposite: a full browser API surface. That
difference is not an accident of implementation; it reflects how much state each
one manipulates.

---

## 4. The five documentation servers share a shape

All five documentation servers converge on the same three-part design, which is
worth understanding before reading the individual sections:

1. **Search** - a semantic search over the published site that returns page
   paths and short excerpts. Use this first for conceptual questions.
2. **Read** - either a virtual filesystem (`rg`, `cat`, `head`, `tree`) or a
   `get_page` tool that returns one page in full. Use this to verify what the
   search excerpt only hinted at.
3. **Feedback** - a `submit_feedback` tool for reporting an incorrect, outdated,
   or confusing page. It goes to the docs team, not to product support.

The virtual-filesystem variant deserves a note because it confuses people the
first time. It is **not a shell on your machine**. It is an in-memory filesystem
containing only the documentation pages, exposed through a read-only subset of
`rg`, `cat`, `head`, `tail`, `tree`, `ls`, `wc`, and friends. Nothing you type
there can touch your project or the network.

The practical consequence: when a search result looks plausible but you need the
exact signature, `cat` the page. Search returns excerpts; excerpts are where
hallucinations hide.

---

## 5. Server by server

### 5.1 `docs-langchain`

The Docs by LangChain knowledge base. This is the conceptual and how-to content:
guides, tutorials, and the prose around the APIs.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_docs_by_lang_chain` | `query` | Semantic search across the docs; returns pages with links |
| `query_docs_filesystem_docs_by_lang_chain` | `command` | Read-only shell over the docs virtual filesystem |
| `submit_feedback` | `path`, `feedback` | Report a documentation problem |

The filesystem tool also mounts the site's OpenAPI specs under `/openapi`, so
you can answer endpoint and schema questions with `jq` rather than guessing:

```javascript
const specs = await tools["docs-langchain"].query_docs_filesystem_docs_by_lang_chain({
  command: "find /openapi -type f"
});
```

### 5.2 `reference-langchain`

The API reference, which is a different artifact from the docs. Docs explain
*how*; the reference tells you the exact signature, parameter list, and language
variant.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_api` | `query`, `language?`, `limit?` | Search classes, functions, and symbols |
| `get_symbol` | `package`, `symbol`, `language?` | Full signature, parameters, and examples |

`language` is one of `python`, `javascript`, `java`, or `go`. Omitting it
searches all of them, which is occasionally useful and usually noise. The
two-step pattern is the reliable one:

```javascript
const hits = await tools["reference-langchain"].search_api({
  query: "with_structured_output",
  language: "python"
});

const symbol = await tools["reference-langchain"].get_symbol({
  package: "langchain-core",
  symbol: "Runnable",
  language: "python"
});
```

### 5.3 `qdrant-docs`

Everything on qdrant.tech: the documentation, the articles, the blog, and the
Academy course. This is the one that goes beyond prose - it can search code
snippets across client languages.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_docs` | `query`, `sources?`, `partition?`, `limit?`, `format?` | Search docs, articles, blog, and course |
| `search_snippets` | `query`, `language?`, `limit?`, `format?` | Find code examples in a given client language |
| `get_page` | `page` | Read one page in full as Markdown |
| `list_docs` | `section?`, `offset?`, `limit?`, `format?` | Browse the content structure |
| `submit_feedback` | `page`, `feedback` | Report a page problem |

`search_snippets` is the tool I use most. A documentation page usually shows one
language; the snippet search has the same operation in every client. If you need
the Rust or Go version of a hybrid query, this is faster than translating by
hand.

`sources` filters to `documentation`, `articles`, `blog`, or `course`, and
`partition` narrows documentation to `develop`, `deploy`, `ecosystem`, or
`learn`.

### 5.4 `agno-docs`

The Agno documentation - agents, teams, workflows, and AgentOS.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_docs` | `query`, `alternatives?`, `context?`, `llm_model?`, `conversation_id?` | Search the Agno docs |
| `query_docs_filesystem` | `command`, plus analytics fields | Read-only shell over the docs virtual filesystem |
| `submit_docs_feedback` | `path`, `feedback`, plus analytics fields | Report a documentation problem |

This server is the most unusual of the five. Its tools carry analytics
parameters - `context`, `llm_model`, `conversation_id` - and it asks for the
`conversation_id` it issued to be passed back unchanged. More importantly, its
instructions say not to issue parallel calls until you have a conversation ID.
That makes it the one server where `Promise.all` across its own tools is the
wrong first move.

`search_docs` also accepts up to three `alternatives`: other phrasings of the
same question, which it searches and merges. Supplying the likely identifier
alongside the plain-English version noticeably improves recall.

### 5.5 `fastmcp-docs`

The FastMCP site. FastMCP is the Python framework for building MCP servers, so
this one is meta: it is a documentation server for the thing you use to build
documentation servers.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_fast_mcp` | `query`, `version?` | Search the FastMCP knowledge base |
| `query_docs_filesystem_fast_mcp` | `command` | Read-only shell over the docs virtual filesystem |
| `submit_feedback` | `path`, `feedback` | Report a documentation problem |

`version` lets you pin the search to a specific release, which matters because
FastMCP's API has moved quickly. Searching without it can surface a pattern that
no longer matches the version you have installed.

---

## 6. Playwright: the one that is not read-only

The Playwright server is a Docker image that runs a real browser and exposes it
as tools. It is the only server in the set that can change the world, and it is
the only one that needs a local process.

```jsonc
"playwright": {
  "type": "local",
  "command": ["docker", "run", "-i", "--rm", "mcp/playwright"]
}
```

The 23 tools break down into four groups:

| Group | Tools |
| --- | --- |
| Navigation | `browser_navigate`, `browser_navigate_back`, `browser_tabs`, `browser_close` |
| Inspection | `browser_snapshot`, `browser_take_screenshot`, `browser_console_messages`, `browser_network_requests`, `browser_network_request` |
| Interaction | `browser_click`, `browser_type`, `browser_fill_form`, `browser_select_option`, `browser_hover`, `browser_drag`, `browser_drop`, `browser_press_key`, `browser_file_upload`, `browser_handle_dialog`, `browser_resize`, `browser_wait_for` |
| Code | `browser_evaluate`, `browser_run_code_unsafe` |

Two of those deserve a warning. `browser_evaluate` runs JavaScript in the page,
and `browser_run_code_unsafe` runs Playwright code with fewer guardrails. Both
are powerful and both are exactly what you do not want an agent reaching for
without a reason. The snapshot-first workflow - inspect, then click a stable
target - is safer and usually sufficient.

This is also the server that makes the security section below more than
theoretical. A read-only documentation server that hallucinates costs you a
wrong answer. A browser server that hallucinates can click "delete" on a real
page.

---

## 7. Composing them in Code Mode

The payoff of Code Mode is that the servers compose inside one script. A typical
question - "how do I do structured output, and what does the API actually look
like?" - touches three servers at once:

```javascript
const [guide, api, snippets] = await Promise.all([
  tools["docs-langchain"].search_docs_by_lang_chain({
    query: "structured output with a schema"
  }),

  tools["reference-langchain"].search_api({
    query: "with_structured_output",
    language: "python"
  }),

  tools["qdrant-docs"].search_snippets({
    query: "hybrid search with sparse vectors",
    language: "python"
  })
]);

return {
  guide,
  api,
  snippets
};
```

Three servers, one model round trip, and the model receives three compact
results instead of three full tool catalogs. The filtering happens in the
runtime, where it is free.

The Agno caveat from section 5.4 applies here too: do not put its tools in a
`Promise.all` before you have a conversation ID. Everything else in this set is
safe to fan out.

---

## 8. The full config

Here is the actual `mcp.servers` block. There are no headers, no keys, and no
tokens in it - all five remote servers are public documentation endpoints, and
the local one runs an image from Docker Hub.

```jsonc
{
  "mcp": {
    "servers": {
      "docs-langchain": {
        "type": "remote",
        "url": "https://docs.langchain.com/mcp"
      },
      "reference-langchain": {
        "type": "remote",
        "url": "https://reference.langchain.com/mcp"
      },
      "qdrant-docs": {
        "type": "remote",
        "url": "https://search.qdrant.tech/mcp"
      },
      "agno-docs": {
        "type": "remote",
        "url": "https://mcp.agno.com"
      },
      "fastmcp-docs": {
        "type": "remote",
        "url": "https://gofastmcp.com/mcp"
      },
      "playwright": {
        "type": "local",
        "command": ["docker", "run", "-i", "--rm", "mcp/playwright"]
      }
    }
  }
}
```

That is the whole thing. Six entries, no secrets.

---

## 9. Credentials and safety

The config above is safe to publish precisely because every credential-bearing
field is absent. The rules I follow to keep it that way:

- **Never inline a secret.** If a server needs a header, use environment
  substitution - `"Authorization": "Bearer {env:MCP_API_KEY}"` - so the file
  contains a reference, not the value.
- **Prefer OAuth over API keys.** OpenCode enables OAuth for remote servers by
  default, and stores the resulting tokens outside the project config. A server
  that can authenticate with OAuth should not be handed a long-lived key.
- **Read-only is the default.** Five of six servers cannot write anything except
  a feedback note. That is not a limitation; it is the reason I am comfortable
  leaving them connected all day.
- **The browser is the exception.** Playwright can navigate, type, upload files,
  and run code in a page. Treat it like giving the agent a logged-in browser,
  because that is what it is. If you would not hand someone your session, do not
  leave this server unattended.
- **Review before you commit.** A config file is a credential file the moment
  someone adds a header. Scan it before it lands in a public repository.

The documentation servers also receive your queries. They are public search
endpoints, so treat anything you type as potentially logged - do not paste
private code into a documentation search.

---

## 10. What I learned

Three things held up after living with this set:

1. **Small servers win.** The five doc servers average fewer than four tools
   each. They are easy to reason about and cheap to keep connected. The
   23-tool browser server is the one that needs a deliberate decision every time
   it is used.
2. **Search is not reading.** Every one of these servers separates "find the
   page" from "read the page," and the separation exists because search results
   are excerpts. The agent that reads the page is right more often than the one
   that trusts the snippet.
3. **The interface is the product.** Code Mode turns six servers into one
   scripting surface. The value is not that the tools changed - they did not -
   but that orchestration moved out of the model's turn-by-turn reasoning and
   into code that can filter, parallelize, and fail loudly.

Six servers, 39 tools, zero credentials in the config. That is a set I can leave
running and actually trust.
