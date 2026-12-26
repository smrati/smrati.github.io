---
title: Overview
description: Notes on agentic AI systems and MCP.
sidebar:
  order: 1
---

Notes on agentic workflows and Model Context Protocol live in this section.

## What you will learn

| Step | Topic |
| --- | --- |
| 1 | [Day 6: Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/) |
| 2 | [Day 8: Advanced Agentic AI with LangGraph](/agents/advanced-agentic-ai-langgraph/) |
| 3 | [MCP Code Mode](/agents/mcp-code-mode/) |
| 4 | [The MCP Servers I Actually Use](/agents/mcp-servers-i-use/) |

[Day 6: Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/)
covers the difference between traditional LLM workflows and agents, the ReAct
execution loop, tool calling, autonomy and human-in-the-loop controls, agent
memory and state, single-agent versus multi-agent architecture, LangGraph
orchestration, MCP, production reliability, security, observability, cost and
agent evaluation.

[Day 8: Advanced Agentic AI with LangGraph](/agents/advanced-agentic-ai-langgraph/)
picks up where Day 6 stops: state and reducers, nodes and conditional edges, a
model-driven tool-calling loop, planning and parallel execution, checkpointing
and idempotency, human approval with interrupts, retries and fallbacks,
supervisor and subgraph architectures, production architecture, observability,
evaluation and agent security.

[MCP Code Mode](/agents/mcp-code-mode/) explains how Code Mode replaces a large
catalogue of MCP tool schemas with a single `execute(code)` interface the model
writes against, and what that changes about orchestration, context and failure
modes.

[The MCP Servers I Actually Use](/agents/mcp-servers-i-use/) is a tour of six
MCP servers wired into a coding agent - what each is for, the tools it exposes,
and the exact configuration behind them.
