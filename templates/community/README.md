# Community templates

A place for CV templates shared by people who use CandidatAI. The app does not load anything from
this folder yet: it is the agreed format for a future gallery.

Each template goes in its own folder, `templates/community/<id>/`, exactly as the app exports it
with **Export to a file** (a `.cai-template` is that folder zipped):

```
templates/community/<id>/
  cai-template.json   format version, id, name and engine
  template.yaml       the template's metadata (docs/CV_TEMPLATES.md)
  template.docx       or template.html + style.css
  letter.docx         optional: matching cover letter (or letter.html + letter.css)
  fonts/              optional, with the font licence (e.g. OFL.txt)
```

Before proposing one:

- Export it from the app, so the personal-data check runs and the original CV and previews are
  left out. Do not add `source.*` files or previews made with a real profile.
- Fonts must allow redistribution (for example, SIL Open Font License) and include their licence.
- No remote resources, scripts or SVG: the app rejects them on import.
- Import the `.cai-template` into a clean install and check its preview with the sample candidate.

Open a pull request with the folder and a screenshot of the preview. See `CONTRIBUTING.md`.
