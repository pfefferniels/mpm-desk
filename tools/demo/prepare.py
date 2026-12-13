"""
The starting point of the demo: the reconstruction of WM 225 as welte225.org publishes it, cut
back to its base text — the takes, which reading is taken, and what the roll read wrong — so that
the Describe desk opens on a performance nothing has been said of yet.

    python3 tools/demo/prepare.py <demo dir>
"""
import json
import os
import sys
import urllib.request

out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'demo')
os.makedirs(out, exist_ok=True)

for name in ('transcription.mei', 'work.json'):
    with urllib.request.urlopen(f'https://welte225.org/mpm/{name}') as response:
        open(os.path.join(out, f'published-{name}'), 'wb').write(response.read())

# What settles the text, and what the document is: every other call is interpretation.
BASE = {'AlignSource', 'MakeChoice', 'Modify', 'CorrectPedal', 'InsertMetadata', 'ProcessVoices'}

work = json.load(open(os.path.join(out, 'published-work.json')))
work['provenance'] = [call for call in work['provenance'] if call['name'] in BASE]
json.dump(work, open(os.path.join(out, 'work.json'), 'w'), ensure_ascii=False)
os.replace(os.path.join(out, 'published-transcription.mei'), os.path.join(out, 'transcription.mei'))
print(f'{len(work["provenance"])} calls of the base text -> {out}')
