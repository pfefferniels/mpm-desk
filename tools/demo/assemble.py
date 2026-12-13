"""
Cuts a recorded run into a video: what the reader does plays in real time, the stretches in which
the expert is thinking are sped up, with a badge saying how much and how long it really took.

    python3 tools/demo/assemble.py <demo dir>/run <out.mp4> [--target 7] [--from <seconds>]

The video starts on the Describe desk, where the run marked it, or at `--from` seconds into it.
"""
import json
import os
import subprocess
import sys

run = os.path.abspath(sys.argv[1])
out = os.path.abspath(sys.argv[2])
TARGET = float(sys.argv[sys.argv.index('--target') + 1]) if '--target' in sys.argv else 7.0
FONT = '/usr/share/fonts/opentype/inter/Inter-Medium.otf'
FONT_BOLD = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'

data = json.load(open(f'{run}/events.json'))
frames = data['frames']
events = data['events']

# The waits, as (start, end, label) in seconds of the recording.
waits = []
for e in events:
    if e['kind'] == 'wait-start':
        start = e
    elif e['kind'] == 'wait-end':
        waits.append((start['t'], e['t'], e['label']))

NICE = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100]


def speed_for(length):
    want = max(2.0, length / TARGET)
    return min(NICE, key=lambda s: abs(s - want))


speeds = [speed_for(b - a) for a, b, _ in waits]


def speed_at(t):
    for (a, b, _), s in zip(waits, speeds):
        if a <= t < b:
            return s
    return 1.0


# Cut the opening: the video starts once the Describe desk has laid out the roll.
first = (
    float(sys.argv[sys.argv.index('--from') + 1]) if '--from' in sys.argv
    else next((e['t'] for kind in ('describe', 'open') for e in events if e['kind'] == kind), 0.0)
)

lines = []
clock = 0.0
mapped = []  # (recording time, output time) for every frame
for i, f in enumerate(frames):
    t = f['t']
    nxt = frames[i + 1]['t'] if i + 1 < len(frames) else t + 2.0
    if nxt <= first:
        continue
    t = max(t, first)
    # A frame may straddle the start or end of a wait: split its duration where the speed changes.
    dur = 0.0
    cur = t
    edges = sorted({x for a, b, _ in waits for x in (a, b) if t < x < nxt})
    for edge in edges + [nxt]:
        dur += (edge - cur) / speed_at(cur)
        cur = edge
    mapped.append((t, clock))
    clock += dur
    lines.append(f"file '{run}/frames/{f['file']}'\nduration {dur:.4f}\n")
lines.append(f"file '{run}/frames/{frames[-1]['file']}'\n")
open(f'{run}/concat.txt', 'w').write(''.join(lines))


def out_time(t):
    """Where a moment of the recording falls in the video."""
    best = 0.0
    for rt, ot in mapped:
        if rt <= t:
            best = ot + (t - rt) / speed_at(rt)
        else:
            break
    return best


filters = ['fps=30', 'scale=1920:1080:flags=lanczos']
for i, ((a, b, label), s) in enumerate(zip(waits, speeds)):
    oa, ob = out_time(a), out_time(b)
    text_file = f'{run}/badge{i}.txt'
    # The real time the expert has been thinking, counted up as the sped-up stretch plays.
    real = f'(t-{oa:.3f})*{s}'
    open(text_file, 'w').write(
        f'» ×{s}   The expert is thinking — '
        f'%{{eif:trunc({real}/60):d}}:%{{eif:mod(trunc({real}),60):d:2}}'
    )
    filters.append(
        f"drawtext=fontfile={FONT_BOLD}:textfile={text_file}:expansion=normal:fontsize=34:fontcolor=white:"
        f"box=1:boxcolor=0x1f2a6b@0.88:boxborderw=18:x=(w-text_w)/2:y=h-text_h-110:"
        f"enable='between(t,{oa:.3f},{ob:.3f})'"
    )
    print(f'wait {i}: "{label}" {b - a:.0f}s real -> {(ob - oa):.1f}s at x{s}  [{oa:.1f}-{ob:.1f}]')

# A title over the first seconds.
title = f'{run}/title.txt'
open(title, 'w').write('MPM Desk · Describe desk — Schumann, Träumerei (Welte-Mignon 225, Grünfeld)')
filters.append(
    f"drawtext=fontfile={FONT}:textfile={title}:fontsize=34:fontcolor=white:box=1:boxcolor=0x111111@0.78:"
    f"boxborderw=18:x=(w-text_w)/2:y=h-text_h-110:enable='between(t,0.3,4.3)':alpha='min(1,min((t-0.3)/0.4,(4.3-t)/0.4))'"
)
filters.append('format=yuv420p')

cmd = [
    'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{run}/concat.txt',
    '-vf', ','.join(filters), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', out,
]
subprocess.run(cmd, check=True)
print(f'video: {clock:.1f}s -> {out}')
