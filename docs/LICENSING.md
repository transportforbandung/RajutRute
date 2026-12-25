# Licensing

Not legal advice. Checked 18 December 2026.

## This project
**AGPL-3.0** (owner's decision, 26 December 2026, chosen when creating the GitHub repository `transportforbandung/RajutRute`). Copyright Transport for Bandung. `package.json` says `AGPL-3.0-only`. Data files keep their own licences (`THIRD_PARTY_NOTICES.md`); OSM data is ODbL. Do not change the licence without the owner.

| Option | Meaning |
|---|---|
| Stay without a licence | Private use, or a public site with closed source. Allowed |
| MIT | Anyone may reuse it, also in closed products |
| AGPL-3.0 | Anyone may reuse it, but changed versions offered to others must be open too. Relatify and osmptparser use this |

## Projects that inspired this one

| Project | Licence | What we took |
|---|---|---|
| Relatify | AGPL-3.0 | Ideas only: one button per platform, tapping to add or remove roads, kinds of warnings |
| osmptparser | AGPL-3.0 | Ideas only: kinds of checks. It is not included or called |
| CualBondi website | Source not found | Ideas only: issue list, splitting by hand, loading only near gaps |
| StreetComplete | GPL-3.0 (confirm) | One idea: entrances that stick to walls. Its code was not read |

Copyright covers code and text, not ideas or the way a tool behaves.

**Check done:** our files were compared with 40 Relatify files and 15 osmptparser files. No shared run of 12 or more code tokens was found, except an ordinary HTML charset line, and no shared sentences. This finds copied text. It cannot prove that no structure was translated from another language. Claude read parts of both sources while designing this, then wrote the code separately, with a different route-finding method (A* with a count of repeated roads, instead of Relatify's depth-first search).

## Rules
1. Never paste, port or translate code from Relatify or osmptparser. Do not open their source while writing the matching feature.
2. If one of them is ever needed, the owner must first choose AGPL-3.0 for this project.
3. Every new dependency: check its licence, add it to `THIRD_PARTY_NOTICES.md`.
4. No logos, icons or screenshots from other tools.
5. Do not name the app so that it looks like an official OSM or Relatify product. Check OSM's trademark policy before choosing a name with "OSM" or "OpenStreetMap".
