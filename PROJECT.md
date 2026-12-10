# Project notes

Source files for the application and the website are held in this chat's workspace.

## Layout in the workspace

```
index.html          Application shell
agents.js           Ten stage definitions and their output schemas
workflow.js         Workflow engine: request assembly, transport, sample records
pipeline.js         Runner: executes stages in order, validates each handoff
analyst.js          Campaign recommender, weekly review engine, decision rules
clientreport.js     Client-facing weekly report builder
wallet.js           Per-client prepaid wallet ledger
app.js              Interface
build.py            Inlines everything into the single-file build
ad-agency-os.html   Single-file build of the app
site/index.html     Landing page
site/about.html     About
site/privacy.html   Privacy Policy
site/terms.html     Terms of Service
site/assets/        Stylesheet
```

See README.md for what works and what is not connected.
