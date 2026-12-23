"""The sounds that say what the recording does while nothing is on screen (signals.ts), made with the notes of upstream's
scripts/dictation-sounds.py: Python stdlib only, the same files every time.

Usage: python3 brand/sounds.py
"""
import importlib.util, os

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('notes', os.path.join(here, '..', 'scripts', 'dictation-sounds.py'))
n = importlib.util.module_from_spec(spec); spec.loader.exec_module(n)
note, mix = n.note, n.mix

A3, Cs4, E4, A4, Cs5, E5, A5 = 220.0, 277.18, 329.63, 440.0, 554.37, 659.26, 880.0

# The recorder leaves the player of these out once Core Audio lists it, so each begins with a moment of silence.
LEAD = 0.25

# up: it records. down: it stopped. three low knocks, twice: something is wrong. one high ring, twice: a call began.
SOUNDS = {
    'rec-start': (mix([(0.0, 0.9, note(A4, 0.040, 0.45)), (0.09, 0.95, note(Cs5, 0.040, 0.36)), (0.18, 1.0, note(A5, 0.080, 0.27))], 0.45), 0.17),
    'rec-stop': (mix([(0.0, 0.9, note(A5, 0.040, 0.50)), (0.09, 0.95, note(E5, 0.040, 0.41)), (0.18, 1.0, note(A4, 0.090, 0.32))], 0.50), 0.17),
    'rec-trouble': (mix([(b + i * 0.13, 1.0, note(f, 0.050, 0.30)) for b in (0.0, 0.62) for i, f in enumerate((E4, E4, A3))], 1.25), 0.26),
    'rec-call': (mix([(0.0, 1.0, note(E5, 0.110, 0.70)), (0.28, 0.8, note(E5, 0.110, 0.42))], 0.70), 0.15),
}

out = os.path.join(here, 'art', 'sounds')
os.makedirs(out, exist_ok=True)
for name, (x, peak) in SOUNDS.items():
    n.write(os.path.join(out, name + '.wav'), [0.0] * int(n.SR * LEAD) + x, peak)
