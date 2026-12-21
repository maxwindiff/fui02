# fui02

This repository holds two FUI toolkits, the data generators behind AX's workbench apps, and the design material both toolkits came from.

- `vx/`: VX, a vector-CRT toolkit with two mock operations apps (plant, ground) and two demo tabs
- `ax/`: AX, a dark analyst toolkit with a gallery and five workbench apps (train, perf, interp, binary, sim)
- `datagen/`: scripts that generate the workbench data with PyTorch, transformers, clang and MuJoCo
- `docs/`: reference analyses (themes, motion, process videos), each toolkit's design brief, and the plans, reports and critiques from building them
- `tools/`: scripts for contact sheets, procedural patterns and rendered-frame capture
- `.agents/skills/`: the FUI design skills, linked into `.claude/skills/`

The reference images and clips under `references/` stay out of git because of their size.

The toolkits are experiments, not libraries. Their components, element names, CSS variables and data formats can change or break in any commit, with no versioning or migration path. Use them as inspiration, or copy the code into your own project and modify it there, instead of importing them as a dependency.

## Building

Each toolkit is its own Vite project, so `npm run dev` inside `vx/` or `ax/` works on its own. The root build installs and builds both, then places them under one output directory:

```sh
npm run install:all
npm run build      # dist/index.html, dist/vx/, dist/ax/
```

The root `vercel.json` runs these two commands on Vercel. https://fui02.vercel.app serves the landing page at `/`, VX at `/vx/` and AX at `/ax/`.
