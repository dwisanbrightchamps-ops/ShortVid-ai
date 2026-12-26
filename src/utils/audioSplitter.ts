import {applyEdgeFades, getAudioContext} from './audioHelper';

export interface SilenceInterval {
  startSec: number;
  endSec: number;
  midSec: number;
  durationSec: number;
}

export interface SilenceSplitResult {
  splitPointsSec: number[]; // length === expectedCount - 1
  detectedSilences: SilenceInterval[];
  usedProportionalFallback: boolean;
}

export interface SplitBySilenceOptions {
  rmsThreshold?: number; // default 0.015
  minSilenceMs?: number; // default 250ms
  lineWeights?: number[]; // optional relative character lengths per expected segment
}

/**
 * Analyzes an AudioBuffer for silent gaps (RMS < 0.015 for >= 250ms) and picks
 * the best `expectedCount - 1` split timestamps to divide a batch TTS recording
 * back into individual dialogue line clips.
 */
export function splitAudioBySilence(
  audioBuffer: AudioBuffer,
  expectedCount: number,
  options: SplitBySilenceOptions = {},
): SilenceSplitResult {
  const totalDuration = audioBuffer.duration;
  const neededSplits = Math.max(0, expectedCount - 1);

  if (neededSplits === 0 || totalDuration <= 0.1) {
    return {
      splitPointsSec: [],
      detectedSilences: [],
      usedProportionalFallback: false,
    };
  }

  const rmsThreshold = options.rmsThreshold ?? 0.015;
  const minSilenceSec = (options.minSilenceMs ?? 250) / 1000;

  const sampleRate = audioBuffer.sampleRate;
  const channel = audioBuffer.getChannelData(0);
  const hopSamples = Math.max(64, Math.floor(sampleRate * 0.01)); // 10ms analysis frame
  const totalFrames = Math.floor(channel.length / hopSamples);

  const silences: SilenceInterval[] = [];
  let inSilence = false;
  let silenceStartFrame = 0;

  for (let f = 0; f < totalFrames; f += 1) {
    const startIdx = f * hopSamples;
    const endIdx = Math.min(channel.length, startIdx + hopSamples);
    let sumSq = 0;
    for (let i = startIdx; i < endIdx; i += 1) {
      const s = channel[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, endIdx - startIdx));

    if (rms < rmsThreshold) {
      if (!inSilence) {
        inSilence = true;
        silenceStartFrame = f;
      }
    } else if (inSilence) {
      inSilence = false;
      const startSec = (silenceStartFrame * hopSamples) / sampleRate;
      const endSec = (f * hopSamples) / sampleRate;
      const dur = endSec - startSec;
      // Ignore leading/trailing outer silence margins
      if (dur >= minSilenceSec && startSec > 0.12 && endSec < totalDuration - 0.12) {
        silences.push({
          startSec,
          endSec,
          midSec: (startSec + endSec) / 2,
          durationSec: dur,
        });
      }
    }
  }

  // Compute expected proportional target split times from line character lengths
  const weights =
    options.lineWeights && options.lineWeights.length === expectedCount
      ? options.lineWeights.map((w) => Math.max(4, w))
      : Array.from({length: expectedCount}, () => 1);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  const targetPoints: number[] = [];
  let acc = 0;
  for (let i = 0; i < neededSplits; i += 1) {
    acc += weights[i];
    targetPoints.push((acc / totalWeight) * totalDuration);
  }

  if (silences.length === neededSplits) {
    return {
      splitPointsSec: silences.map((s) => Number(s.midSec.toFixed(3))),
      detectedSilences: silences,
      usedProportionalFallback: false,
    };
  }

  if (silences.length > neededSplits) {
    // Score each silence by duration + proximity to proportional target boundaries
    // Greedy ordered match preserving strict chronological ordering
    const selected: SilenceInterval[] = [];
    let minIdx = 0;

    for (let i = 0; i < neededSplits; i += 1) {
      const target = targetPoints[i];
      const remainingNeeded = neededSplits - 1 - i;
      const maxIdx = silences.length - 1 - remainingNeeded;

      let bestIdx = minIdx;
      let bestScore = -Infinity;

      for (let j = minIdx; j <= maxIdx; j += 1) {
        const cand = silences[j];
        const distRatio = Math.abs(cand.midSec - target) / Math.max(0.5, totalDuration);
        // Favor long silences near the expected proportional position
        const score = cand.durationSec * 2.2 - distRatio * 3.0;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }

      selected.push(silences[bestIdx]);
      minIdx = bestIdx + 1;
    }

    return {
      splitPointsSec: selected.map((s) => Number(s.midSec.toFixed(3))),
      detectedSilences: silences,
      usedProportionalFallback: false,
    };
  }

  // Fewer detected silences than needed: keep detected ones sorted and fill gaps proportionally
  const used = new Set<number>();
  const finalPoints: number[] = [];

  for (let i = 0; i < neededSplits; i += 1) {
    const target = targetPoints[i];
    let bestIdx = -1;
    let bestDist = totalDuration * 0.22;

    silences.forEach((s, idx) => {
      if (used.has(idx)) return;
      const dist = Math.abs(s.midSec - target);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });

    if (bestIdx !== -1) {
      used.add(bestIdx);
      finalPoints.push(Number(silences[bestIdx].midSec.toFixed(3)));
    } else {
      finalPoints.push(Number(target.toFixed(3)));
    }
  }

  // Guarantee strict monotonically ascending timestamps with small minimum spacing
  finalPoints.sort((a, b) => a - b);
  for (let i = 0; i < finalPoints.length; i += 1) {
    const minAllowed = i === 0 ? 0.15 : finalPoints[i - 1] + 0.15;
    const maxAllowed = totalDuration - 0.15 * (finalPoints.length - i);
    finalPoints[i] = Number(
      Math.max(minAllowed, Math.min(maxAllowed, finalPoints[i])).toFixed(3),
    );
  }

  return {
    splitPointsSec: finalPoints,
    detectedSilences: silences,
    usedProportionalFallback: true,
  };
}

/**
 * Slices an AudioBuffer between [startSec, endSec] with optional quiet edge trimming
 * and applies clean 10ms fade-in / 30ms fade-out so clips join seamlessly.
 */
export function sliceAudioBuffer(
  source: AudioBuffer,
  startSec: number,
  endSec: number,
  trimSilence = true,
): AudioBuffer {
  const ctx = getAudioContext();
  const sr = source.sampleRate;
  const chCount = source.numberOfChannels;

  let sIdx = Math.max(0, Math.min(source.length - 1, Math.floor(startSec * sr)));
  let eIdx = Math.max(sIdx + 1, Math.min(source.length, Math.floor(endSec * sr)));

  if (trimSilence) {
    const ch0 = source.getChannelData(0);
    const padSamples = Math.floor(sr * 0.045); // retain 45ms breath padding
    const trimThresh = 0.01;

    let firstLoud = sIdx;
    while (firstLoud < eIdx && Math.abs(ch0[firstLoud]) < trimThresh) {
      firstLoud += 1;
    }
    if (firstLoud < eIdx) {
      sIdx = Math.max(sIdx, firstLoud - padSamples);
    }

    let lastLoud = eIdx - 1;
    while (lastLoud > sIdx && Math.abs(ch0[lastLoud]) < trimThresh) {
      lastLoud -= 1;
    }
    if (lastLoud > sIdx) {
      eIdx = Math.min(eIdx, lastLoud + padSamples);
    }
  }

  const length = Math.max(1, eIdx - sIdx);
  const sliced = ctx.createBuffer(chCount, length, sr);
  for (let ch = 0; ch < chCount; ch += 1) {
    const srcData = source.getChannelData(ch);
    const dstData = sliced.getChannelData(ch);
    dstData.set(srcData.subarray(sIdx, eIdx));
  }

  return applyEdgeFades(sliced);
}

export function extractWaveformPeaks(buffer: AudioBuffer, barCount = 160): number[] {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / barCount));
  const peaks: number[] = [];
  let maxPeak = 0.01;

  for (let i = 0; i < barCount; i += 1) {
    const start = i * step;
    const end = Math.min(data.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j += 1) {
      const v = Math.abs(data[j]);
      if (v > peak) peak = v;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => p / maxPeak);
}
