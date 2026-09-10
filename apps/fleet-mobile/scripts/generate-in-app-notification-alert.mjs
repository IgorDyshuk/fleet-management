import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sampleRate = 44_100;
const outputPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../assets/sounds/in-app-notification-alert.wav',
);

const notes = [
  {
    frequency: 860,
    toFrequency: 930,
    overtone: 0.22,
    seconds: 0.09,
    volume: 0.25,
  },
  { frequency: 0, seconds: 0.055 },
  {
    frequency: 860,
    toFrequency: 930,
    overtone: 0.22,
    seconds: 0.09,
    volume: 0.25,
  },
];
const sampleCount = notes.reduce(
  (total, note) => total + Math.round(note.seconds * sampleRate),
  0,
);
const pcm = Buffer.alloc(sampleCount * 2);
let sampleIndex = 0;

for (const note of notes) {
  const noteSamples = Math.round(note.seconds * sampleRate);
  let phase = 0;

  for (let index = 0; index < noteSamples; index += 1) {
    const attackSamples = Math.round(sampleRate * 0.012);
    const releaseSamples = Math.round(sampleRate * 0.035);
    const envelope = Math.min(
      1,
      index / attackSamples,
      (noteSamples - index) / releaseSamples,
    );
    const progress = noteSamples > 1 ? index / (noteSamples - 1) : 0;
    const frequency = note.frequency
      ? note.frequency + ((note.toFrequency ?? note.frequency) - note.frequency) * progress
      : 0;
    phase += (2 * Math.PI * frequency) / sampleRate;
    const wave = Math.sin(phase) + (note.overtone ?? 0) * Math.sin(phase * 2);
    const value = frequency
      ? Math.round(wave * (note.volume ?? 0.25) * envelope * 32_767)
      : 0;
    pcm.writeInt16LE(value, sampleIndex * 2);
    sampleIndex += 1;
  }
}

const wav = Buffer.alloc(44 + pcm.length);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + pcm.length, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(pcm.length, 40);
pcm.copy(wav, 44);

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, wav);
