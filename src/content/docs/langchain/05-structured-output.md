---
title: "LangChain: Structured output"
description: The three ways to get a typed object back, which one works on an OpenAI-compatible endpoint, and why
date: 2026-12-02
sidebar:
  order: 7
---

# LangChain: Structured output

> **Audience:** Anyone who has wanted a model to return an object and got prose, JSON of the wrong shape, or an exception.

Three scripts in `course/05_structured_output/`. This is the lesson where the provider's behaviour matters more than LangChain's, and where the right answer is "try it and see".

---

## Table of Contents

1. [The method that works](#1-the-method-that-works)
2. [The method that half-works](#2-the-method-that-half-works)
3. [The method that is ignored](#3-the-method-that-is-ignored)
4. [When you have to parse it yourself](#4-when-you-have-to-parse-it-yourself)

---

## 1. The method that works

`with_structured_output` takes a schema and returns a Runnable that gives you an object:

```python
structured = model.with_structured_output(
    IncidentAnalysis,
    method="function_calling",
)

result = structured.invoke(incident)
```

```
  type -> IncidentAnalysis
  category          -> database
  priority          -> P1
  affected_service  -> Production database (primary DB instance serving all application traffic)
  summary           -> Production database server stopped responding to connections, causing total application outage for all users.
  steps             -> ['Confirm scope and blast radius: verify whether all inbound requests fail...', ...]
```

The schema is not a filter you apply afterwards. The model is asked to fill it in, and the arguments come back structured.

### What the model did without the schema

This is the interesting part. The same incident, the same model, no schema:

```python
plain = model.invoke(incident)
```

```
  without the schema -> AIMessage
    This is a **SEV-1 / critical availability incident** affecting all users. Prioritize restoration...
```

The model invented a shape of its own - a severity and some prose. Give it a schema and it fills in yours.

### function_calling keeps the text too

```python
reply = model.bind_tools(
    [
        {
            "name": "record_incident",
            "description": "Record an incident analysis.",
            "parameters": IncidentAnalysis.model_json_schema(),
        }
    ]
).invoke(incident)
```

```
  content    -> "I'll analyze and record this incident as a P1 database outage."
  tool_calls -> 1 call(s)
   name      -> record_incident
   args keys -> ['affected_service', 'category', 'priority', 'summary', 'troubleshooting_steps']
   summary   -> Production database server stopped responding to connections, causing a total application outage for all users.
```

The model still talks, and the structured arguments come alongside. That is why this is the most reliable of the three methods: it uses the tool-calling machinery that every provider already has.

---

## 2. The method that half-works

`method="json_mode"` asks the endpoint for a JSON object. It does not tell the model which keys to produce - only the shape.

```
  FAILED -> OutputParserException
      Failed to parse IncidentAnalysis from completion {"isNewTopic": true, "title": "Production Database Outage"}. Got: 5 validation errors for IncidentAnalysis
```

Look closely at what came back. It **is** valid JSON. The endpoint honoured `response_format`. It was just the *wrong* JSON - the model invented `isNewTopic` and `title` rather than the fields you asked for.

> **json_mode guarantees JSON. It does not guarantee your schema.**

That is the whole lesson. The method name sounds stronger than it is.

---

## 3. The method that is ignored

`method="json_schema"` sends the whole schema to the endpoint, asking it to enforce the shape server-side.

```
  FAILED -> ValidationError
      5 validation errors for IncidentAnalysis
```

This endpoint ignores `json_schema` entirely. The model replies with whatever it likes, and the parser validates it against your schema - and fails.

---

## The three, side by side

| Method | What it sends | What you get back | Works here |
| --- | --- | --- | --- |
| `function_calling` | the schema as a tool | text **and** structured arguments | **yes** |
| `json_mode` | `response_format: json_object` | JSON, but not your shape | no |
| `json_schema` | the schema to the endpoint | whatever the model likes | no |

**Pin `method="function_calling"` explicitly.** It is the one that works on this endpoint, and it is the one that works on most providers, because it uses tool calling rather than asking the provider for a special feature.

If you are not sure, test all three once against your own endpoint - it takes two minutes and saves you a week of debugging.

---

## 4. When you have to parse it yourself

Sometimes you cannot use `with_structured_output` at all - an older endpoint, a model that does not do tool calling, a schema the provider cannot express. Then you are back to the manual chain, and you need three things.

### 1. The schema in the prompt

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Extract incident details.\n{format_instructions}"),
        ("human", "{incident}"),
    ]
).partial(format_instructions=parser.get_format_instructions())
```

### 2. A parser

`PydanticOutputParser`, covered in the [output parsers lesson](/langchain/04-output-parsers/).

### 3. A retry

```python
resilient = chain.with_retry(
    stop_after_attempt=3,
    retry_if_exception_type=(OutputParserException,),
)
```

```
  after retries -> IncidentAnalysis
     category: database
     priority: P1
```

A parse failure is a normal, recoverable event. Retry it the same way you retry a flaky HTTP call.

### And then compare

```python
structured = model.with_structured_output(
    IncidentAnalysis, method="function_calling"
)
result = structured.invoke(incident)
```

```
  category: database
  priority: P1
```

No parser, no retry, no prompt instructions. The schema travels with the request instead of inside the prompt.

---

## What to take away

- **`method="function_calling"` is the one that works** on an OpenAI-compatible endpoint, and on most providers besides.
- **`json_mode` guarantees JSON, not your schema.** The model will invent keys.
- **`json_schema` may be ignored entirely** by a compatible server.
- **Pin the method.** The default varies, and the failure modes look like different bugs.
- **The manual route works**, but it needs the schema in the prompt, a parser, and a retry.
