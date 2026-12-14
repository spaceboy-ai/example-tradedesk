---
prompt: "build a tool that splits a shared grocery bill between housemates"
name: Tallybird
kind: tool
surfaces:
    - { id: app, form: phone, primary: split }
landing: required
screens:
    - { id: landing, name: Front page, route: /, surface: site, widths: [390, 1440] }
    - {
          id: split,
          name: Split,
          route: /split,
          surface: app,
          auth: signed-out,
          widths: [390, 1440],
          states: [empty, loading, error],
      }
    - { id: history, name: History, route: /history, surface: app, auth: signed-out, widths: [390, 1440] }
flows:
    - { id: split-a-bill, steps: [landing, split, history] }
user_direction: null
---

# Audience

Students and young workers sharing a flat in Porto, on their phones, standing in the kitchen with the receipt still in hand.

# What this category must have

The receipt's lines, who had what, one total per person, and a way to send each share.

# Tone

Brisk, warm, exact. Say what it costs and who owes it.

# Invented world

Three housemates (Oona, Ravi, Teodor) in a flat in Porto. Thursday shop €52.55; prices in euros; dates in late November.

# Done means

A bill can be split from the front page to the history list.
