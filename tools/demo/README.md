# Demo video of the Describe desk

A sped-up recording of the opening of Träumerei described on the Describe desk in six remarks,
each turned into steps by the expert: the first waited for, the others made while it reads them.
Your actions play in real time; the stretches in which the expert is waited for are sped up, with
a badge giving the factor.

```sh
npm run dev                                         # the editor at http://localhost:5173/editor
python3 tools/demo/prepare.py demo                  # WM 225 from welte225.org, base text only
EXPERT_KEY=… node tools/demo/record.cjs demo --expert
python3 tools/demo/assemble.py demo/run demo/describe-desk.mp4
```

Without `--expert` nothing is asked: a dry run of the gestures. Needs Playwright with Chromium,
ffmpeg with drawtext, and the Inter font. `HTTPS_PROXY`, where set, is the browser's way out.
