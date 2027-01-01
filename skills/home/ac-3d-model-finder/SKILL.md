---
name: ac-3d-model-finder
description: Find 3D-printable models for something the user needs and bring back the 10 best, ranked by popularity (downloads, likes, ratings, makes), searched by a sub-agent on Printables, MakerWorld, Thingiverse, Thangs and Cults3D. Use whenever the user asks for a model, an STL/3MF, or something to print for a purpose ("um modelo de porta papel toalha", "procura um suporte de headset", "is there a model for X?", "acha um organizador para imprimir"), even without saying "search". Not for slicing or printing a file the user already has (that is ac-anycubic-print), and not for designing a model from scratch.
metadata:
  category: home
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-3d-model-finder/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# 3D model finder

Goal: the user picks a model from a short, honest ranking instead of browsing five sites.

## 1. Ask the mounting style first

If the thing could be mounted on a wall or under something (desk, shelf, cabinet), ask which style the user prefers **before** searching. Offer only the styles that make sense for that object, for example: standing on the desk, clamp on the edge, on the wall, under the desk or cabinet. Use a single question, with the question tool if there is one.

Skip the question if the user already said it, or if the object has no mounting choice (a figurine, a phone case).

This user tends to prefer 3M tape over screws. Don't assume it decides the style, but say for each model whether it has a flat face for tape.

## 2. Search with a sub-agent

Start one sub-agent per object, so the search pages stay out of the main conversation. Without a sub-agent tool, do the search yourself with the same rules. While it runs, say so; report nothing until it returns.

Put all of this in its prompt:

- The object, what it has to hold (size, weight) and the preferred style.
- Sources: Printables, MakerWorld, Thingiverse, Thangs, Cults3D.
- Rank by popularity: downloads, likes or stars, rating with number of votes, user makes. These are different measures on different sites, so show which one each number is and don't add them up. Between similar numbers, prefer real user photos, no supports, no extra hardware.
- **10 models:** 8 in the preferred style and **2 with a different layout** (another mounting style, or a clearly different design if there is no mounting), so the user can change direction without a new search. Mark those 2 as alternatives. With no preference, mix the styles and still include 2 unusual designs.
- Printer limits: Anycubic Kobra X, 260 x 260 x 260 mm, 0.4 mm nozzle. Ask the user or check the printer for the loaded material; don't assume it. Flag authors who ask for a tougher material than that.
- For each model: name, author, direct link, mounting style, flat face for tape, fits the printer (dimensions if stated), supports, extra hardware, print time and grams if stated, popularity numbers, license, one line on why.
- Never invent a value: write "not stated". Mark each number as read on the model page or taken from a search snippet or third-party mirror.
- Read-only: no downloads, logins or accounts. Many of these sites refuse automated page reads (403). When one does, don't work around the block; use search snippets and pages that do open, and name the sites that refused.
- If fewer than 10 good models exist, return the ones found and say so. Don't pad the list.

## 3. Show the result

Answer in the user's language with one table of the 10, preferred style first, then the 2 alternatives: link, mounting, what it needs, popularity. Say once which data was not verified. Recommend one to print first and why.

Then ask the user to download the chosen STL or 3MF and send its path. Slicing, checking and printing it is the job of `ac-anycubic-print`; nothing is sent to the printer from this skill.
