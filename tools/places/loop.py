"""Cuts a calm, even stretch out of a long recording and turns it into a background loop. Run it with Blender."""
import os, sys
import aud
import numpy as np

LONGEST, FADE = 80, 4
given = sys.argv[sys.argv.index("--") + 1:]
source, target = (os.path.abspath(p) for p in given[:2])
LOUD = float(given[2]) if len(given) > 2 else 0.1  # birds sound louder than they measure, and an empty room should be barely there
sound = aud.Sound.file(source)
rate, _ = sound.specs
rate = int(rate)
samples = sound.data()
if samples.shape[1] == 1:
    samples = np.repeat(samples, 2, 1)

SECONDS = min(LONGEST, int(len(samples) / rate) - FADE - 6)  # short recordings make a shorter loop

# Loudness of every tenth of a second. The best stretch has no sudden bangs or voices close by.
hop = rate // 10
level = 20 * np.log10(np.sqrt((samples[:len(samples) // hop * hop].reshape(-1, hop * 2) ** 2).mean(1)) + 1e-6)
size = (SECONDS + FADE) * 10
def unrest(at):
    part = level[at:at + size]
    return np.percentile(part, 99) - np.median(part) + part.std() + abs(part[:40].mean() - part[-40:].mean())
start = min(range(20, len(level) - size - 20, 5), key=unrest)
print(f"{len(samples) / rate:.0f} s at {rate} Hz, using {start / 10:.0f} to {start / 10 + SECONDS + FADE:.0f} s, unrest {unrest(start):.1f} dB")

cut = samples[start * hop:start * hop + (SECONDS + FADE) * rate].astype(np.float64)
n, m = SECONDS * rate, FADE * rate
rise = np.sqrt(np.linspace(0, 1, m))[:, None]  # the end fades into the beginning
loop = cut[:n].copy()
loop[:m] = loop[:m] * rise + cut[n:n + m] * rise[::-1]
loop *= LOUD / np.sqrt((loop ** 2).mean())
# Hold back what is much louder than the rest, such as a cup put down next to the microphone.
short = rate // 50
power = (np.vstack([loop[-short:], loop, loop[:short]]) ** 2).mean(1).cumsum()
near = 10 * np.log10((power[2 * short:] - power[:-2 * short]) / (2 * short) / LOUD ** 2 + 1e-9)
held = np.minimum(0, 4 - near) * 0.8
smooth = rate // 10
total = np.concatenate([held[-smooth:], held, held[:smooth]]).cumsum()
held = (total[2 * smooth:] - total[:-2 * smooth]) / (2 * smooth)
loop *= 10 ** (np.minimum(held, np.minimum(0, 8 - near) * 0.8) / 20)[:, None]
peak = np.abs(loop).max()
loop = np.where(np.abs(loop) > 0.5, np.sign(loop) * (0.5 + 0.4 * np.tanh((np.abs(loop) - 0.5) / 0.4)), loop)
print(f"peak {peak:.2f}, seam {np.abs(loop[0] - loop[-1]).max():.4f}")
aud.Sound.buffer(loop.astype(np.float32).copy(order="C"), rate).write(target, rate, aud.CHANNELS_STEREO, aud.FORMAT_S16, aud.CONTAINER_OGG, aud.CODEC_VORBIS, 96000, 4096)
