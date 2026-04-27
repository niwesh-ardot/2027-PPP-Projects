# ARDOT 2027 PPP Executive Dashboard

This is a static dashboard package for reviewing the 2027 Pavement Preservation Program scoping status.

## Files

- `index.html` — dashboard page
- `styles.css` — visual styling
- `script.js` — CSV parsing, classification, filtering, and rendering
- `data/ppp_2027_projects.csv` — source dataset
- `assets/ardot-logo.svg` — ARDOT logo

## How to run

Open the folder in VS Code and use Live Server, or run:

```bash
python -m http.server 8000
```

Then visit:

```text
http://localhost:8000
```


Update note: This version preserves the earlier dashboard look and uses the manually entered Decision Bucket column from the CSV as the source of truth.
