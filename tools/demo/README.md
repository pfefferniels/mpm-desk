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
# the GIF in the main README; near-white snapped to white, or the palette has no pure white
W="if(gte(val\,248)\,255\,val)"
ffmpeg -i demo/describe-desk.mp4 -vf "fps=10,scale=960:-1:flags=lanczos,format=rgb24,lutrgb=r='$W':g='$W':b='$W',split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" docs/describe-desk.gif
```

The remarks are in English; `REMARKS=de` has them in German. For a copy to upload elsewhere,
`assemble.py … --crf 14` keeps more of the picture.

Without `--expert` nothing is asked: a dry run of the gestures. Needs Playwright with Chromium,
ffmpeg with drawtext, and the Inter font. `HTTPS_PROXY`, where set, is the browser's way out.
