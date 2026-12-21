// https://chatgpt.com/share/68968374-dfb0-8005-8adf-f2bacdb54c7c

type Mode = "major" | "minor";
type SpelledNote = { midi: number; name: string; pc: number; octave: number };

const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER  = ["B", "E", "A", "D", "G", "C", "F"];

// Natural pitch classes in C major, by letter:
const NAT_PC: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11
};

// Circle-of-fifths positions (major tonics). 0 = C, +1 = G, ... -1 = F, etc.
const FIFTHS_INDEX_MAJOR: Record<string, number> = {
  "C": 0,  "G": 1,  "D": 2,  "A": 3,  "E": 4,  "B": 5,  "F#": 6,  "C#": 7,
  "F": -1, "Bb": -2,"Eb": -3,"Ab": -4,"Db": -5,"Gb": -6,"Cb": -7
};

/** Sharps (positive) or flats (negative) in the key signature; throws for an unsupported tonic. */
function keyAccidentalCount(tonic: string, mode: Mode): number {
  // Minor keys take their relative major's signature.
  const REL_MAJ_FOR_MINOR: Record<string, string> = {
    "A":"C","E":"G","B":"D","F#":"A","C#":"E","G#":"B","D#":"F#","A#":"C#",
    "D":"F","G":"Bb","C":"Eb","F":"Ab","Bb":"Db","Eb":"Gb","Ab":"Cb"
  };

  let majorTonic = tonic;
  if (mode === "minor") {
    majorTonic = REL_MAJ_FOR_MINOR[tonic];
    if (!majorTonic) throw new Error(`Unsupported minor tonic '${tonic}'. Use spellings like A, F#, Bb, etc.`);
  }

  const k = FIFTHS_INDEX_MAJOR[majorTonic];
  if (k === undefined) throw new Error(`Unsupported tonic '${tonic}'.`);
  return k;
}

/** The key signature: which letters carry # or b in the key. */
function keySignature(tonic: string, mode: Mode): Record<string, "" | "#" | "b"> {
  const n = keyAccidentalCount(tonic, mode);
  const sig: Record<string, "" | "#" | "b"> = { A:"", B:"", C:"", D:"", E:"", F:"", G:"" };

  if (n > 0) {
    for (let i = 0; i < n; i++) sig[SHARP_ORDER[i]] = "#";
  } else if (n < 0) {
    for (let i = 0; i < -n; i++) sig[FLAT_ORDER[i]] = "b";
  }
  return sig;
}

/** The pitch class of a letter with an accidental. */
function letterAccToPc(letter: string, acc: "" | "#" | "b"): number {
  const base = NAT_PC[letter];
  const delta = acc === "#" ? 1 : acc === "b" ? -1 : 0;
  return (base + delta + 12) % 12;
}

/**
 * A spelling of `pc` in the key: the diatonic one where there is one, else one with the key's
 * accidental (sharp unless the key has flats), else a natural; ties go to the first letter.
 */
function spellPcInKey(pc: number, sig: Record<string, "" | "#" | "b">): { letter: string; accidental: "" | "#" | "b" } {
  const letters = ["A","B","C","D","E","F","G"];
  const candidates: Array<{ letter: string; accidental: "" | "#" | "b" }> = [];

  for (const L of letters) {
    for (const acc of ["", "#", "b"] as const) {
      if (letterAccToPc(L, acc) === pc) candidates.push({ letter: L, accidental: acc });
    }
  }

  const diatonic = candidates.filter(c => sig[c.letter] === c.accidental);
  if (diatonic.length) {
    diatonic.sort((a, b) => a.letter.localeCompare(b.letter));
    return diatonic[0];
  }

  const sharpCount = Object.values(sig).filter(a => a === "#").length;
  const flatCount  = Object.values(sig).filter(a => a === "b").length;
  const prefer: "#" | "b" = sharpCount >= flatCount ? "#" : "b";

  const preferSet = candidates.filter(c => c.accidental === prefer);
  if (preferSet.length) {
    preferSet.sort((a, b) => a.letter.localeCompare(b.letter));
    return preferSet[0];
  }

  const naturals = candidates.filter(c => c.accidental === "");
  if (naturals.length) {
    naturals.sort((a, b) => a.letter.localeCompare(b.letter));
    return naturals[0];
  }

  candidates.sort((a, b) => a.letter.localeCompare(b.letter));
  return candidates[0];
}

export function spellMidi(midi: number, tonic: string, mode: Mode = "major"): SpelledNote {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const sig = keySignature(tonic, mode);
  const { letter, accidental } = spellPcInKey(pc, sig);
  return { midi, pc, octave, name: `${letter}${accidental}${octave}` };
}

