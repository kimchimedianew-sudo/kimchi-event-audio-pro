import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LoudnessReport, MediaInfo, Peaks, ProcessOptions } from '../shared/types';
import { NATIVE_PLAYABLE_EXT, extOf } from '../shared/defaults';

/**
 * FFmpeg integration. FFmpeg is always run as a separate process (never linked into the app),
 * at below-normal priority so conversions can never starve live playback.
 */
let bins = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };

export function configureFfmpeg(opts: { override?: string; resourcesDir?: string }) {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const candidates: string[] = [];
  if (opts.override) candidates.push(opts.override);
  if (opts.resourcesDir) {
    candidates.push(path.join(opts.resourcesDir, 'ffmpeg', 'ffmpeg' + exe));
    const os = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux';
    candidates.push(path.join(opts.resourcesDir, 'ffmpeg', `${os}-${process.arch}`, 'ffmpeg' + exe));
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      const dir = path.dirname(c);
      const probe = path.join(dir, 'ffprobe' + exe);
      bins = { ffmpeg: c, ffprobe: fs.existsSync(probe) ? probe : 'ffprobe' };
      return bins;
    }
  }
  bins = { ffmpeg: 'ffmpeg' + exe, ffprobe: 'ffprobe' + exe }; // fall back to PATH
  return bins;
}

export function ffmpegStatus(): { path: string; version: string; ok: boolean; license: string } {
  try {
    const r = spawnSync(bins.ffmpeg, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    if (r.status !== 0 || !r.stdout) return { path: bins.ffmpeg, version: '', ok: false, license: '' };
    const first = r.stdout.split('\n')[0] ?? '';
    const ver = /version\s+(\S+)/.exec(first)?.[1] ?? first;
    const conf = /configuration:(.*)/.exec(r.stdout)?.[1] ?? '';
    const license = conf.includes('--enable-nonfree') ? 'nonfree' : conf.includes('--enable-gpl') ? 'GPL' : 'LGPL';
    return { path: bins.ffmpeg, version: ver, ok: true, license };
  } catch {
    return { path: bins.ffmpeg, version: '', ok: false, license: '' };
  }
}

function lowPriority(child: ChildProcess) {
  try {
    if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    /* not permitted on some systems; harmless */
  }
}

interface RunResult { code: number | null; stdout: Buffer; stderr: string }

function run(bin: string, args: string[], opts: { signal?: AbortSignal; onStdout?: (b: Buffer) => void; keepStdout?: boolean } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    lowPriority(child);
    const out: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (b: Buffer) => {
      if (opts.onStdout) opts.onStdout(b);
      if (opts.keepStdout !== false) out.push(b);
    });
    child.stderr.on('data', (b: Buffer) => {
      err += b.toString();
      if (err.length > 200_000) err = err.slice(-100_000);
    });
    const onAbort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (e) => {
      opts.signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Không chạy được FFmpeg (${bin}): ${e.message}`));
    });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

export async function probe(file: string): Promise<MediaInfo> {
  const base: MediaInfo = {
    ok: false, duration: 0, hasAudio: false, hasVideo: false, codec: '', sampleRate: 0, channels: 0,
    title: '', artist: '', formatName: '', playableNatively: false,
  };
  if (!fs.existsSync(file)) return { ...base, error: 'FILE_MISSING' };
  try {
    const r = await run(bins.ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]);
    if (r.code !== 0) return { ...base, error: r.stderr.trim().split('\n').pop() || 'PROBE_FAILED' };
    const j = JSON.parse(r.stdout.toString() || '{}');
    const streams: any[] = j.streams ?? [];
    const a = streams.find((s) => s.codec_type === 'audio');
    // attached cover art in MP3/M4A is reported as a video stream; ignore it
    const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition?.attached_pic));
    const tags = { ...(j.format?.tags ?? {}), ...(a?.tags ?? {}) };
    const lower: Record<string, string> = {};
    for (const k of Object.keys(tags)) lower[k.toLowerCase()] = String(tags[k]);
    const duration = parseFloat(j.format?.duration ?? a?.duration ?? '0') || 0;
    const ext = extOf(file);
    return {
      ok: true,
      duration,
      hasAudio: !!a,
      hasVideo: !!v,
      codec: a?.codec_name ?? '',
      sampleRate: parseInt(a?.sample_rate ?? '0', 10) || 0,
      channels: a?.channels ?? 0,
      title: lower.title ?? '',
      artist: lower.artist ?? lower.album_artist ?? '',
      formatName: j.format?.format_name ?? '',
      playableNatively: !!a && !v && NATIVE_PLAYABLE_EXT.includes(ext),
    };
  } catch (e: any) {
    return { ...base, error: e.message };
  }
}

/** Fully decodes the audio once to verify it is playable (used by the pre-show check). */
export async function verifyDecode(file: string, signal?: AbortSignal): Promise<{ ok: boolean; error?: string }> {
  if (!fs.existsSync(file)) return { ok: false, error: 'FILE_MISSING' };
  const r = await run(bins.ffmpeg, ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-vn', '-map', '0:a:0', '-f', 'null', '-'], { signal, keepStdout: false });
  const errors = r.stderr.trim();
  if (r.code !== 0) return { ok: false, error: errors.split('\n').pop() || 'DECODE_FAILED' };
  // a handful of decoder warnings is normal for real-world MP3s; many means a damaged file
  const lines = errors ? errors.split('\n').length : 0;
  if (lines > 50) return { ok: false, error: `Nhiều lỗi giải mã (${lines})` };
  return { ok: true };
}

export async function computePeaks(file: string, peaksPerSecond = 50): Promise<Peaks> {
  const rate = 8000;
  const per = Math.max(1, Math.floor(rate / peaksPerSecond));
  const data: number[] = [];
  let cur = 0;
  let n = 0;
  let carry: Buffer | null = null;
  const r = await run(
    bins.ffmpeg,
    ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'],
    {
      keepStdout: false,
      onStdout: (chunk) => {
        let b = chunk;
        if (carry) {
          b = Buffer.concat([carry, chunk]);
          carry = null;
        }
        const len = b.length - (b.length % 2);
        if (len < b.length) carry = b.subarray(len);
        for (let i = 0; i < len; i += 2) {
          const v = Math.abs(b.readInt16LE(i)) / 32768;
          if (v > cur) cur = v;
          if (++n >= per) {
            data.push(Math.round(cur * 1000) / 1000);
            cur = 0;
            n = 0;
          }
        }
      },
    },
  );
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').pop() || 'PEAKS_FAILED');
  if (n > 0) data.push(Math.round(cur * 1000) / 1000);
  return { duration: data.length / (rate / per), peaksPerSecond: rate / per, data };
}

export async function analyzeLoudness(file: string): Promise<LoudnessReport> {
  const r = await run(bins.ffmpeg, [
    '-hide_banner', '-nostdin', '-i', file, '-vn', '-map', '0:a:0',
    '-af', 'astats=measure_perchannel=none,loudnorm=print_format=json', '-f', 'null', '-',
  ], { keepStdout: false });
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').pop() || 'ANALYZE_FAILED');
  return parseLoudness(r.stderr);
}

export function parseLoudness(stderr: string): LoudnessReport {
  const num = (s: string | undefined) => {
    if (s == null) return null;
    const v = parseFloat(s);
    return isFinite(v) ? v : null;
  };
  let integratedLufs: number | null = null;
  let truePeakDb: number | null = null;
  let lra: number | null = null;
  const jm = /\{[\s\S]*?"input_i"[\s\S]*?\}/.exec(stderr);
  if (jm) {
    try {
      const j = JSON.parse(jm[0]);
      integratedLufs = num(j.input_i);
      truePeakDb = num(j.input_tp);
      lra = num(j.input_lra);
    } catch {
      /* ignore */
    }
  }
  const overall = stderr.split('Overall').pop() ?? '';
  const peakDb = num(/Peak level dB:\s*(-?[\d.]+|-inf)/.exec(overall)?.[1]);
  const peakCount = num(/Peak count:\s*([\d.]+)/.exec(overall)?.[1]) ?? 0;
  const clipping = peakDb != null && peakDb >= -0.1 && peakCount >= 3;
  return { integratedLufs, truePeakDb, lra, peakDb, clippedSamples: clipping ? peakCount : 0, clipping };
}

export function codecArgs(format: 'mp3' | 'wav16' | 'wav24'): string[] {
  if (format === 'mp3') return ['-c:a', 'libmp3lame', '-b:a', '320k'];
  if (format === 'wav16') return ['-c:a', 'pcm_s16le'];
  return ['-c:a', 'pcm_s24le'];
}

export async function convert(
  input: string, output: string, format: 'mp3' | 'wav16' | 'wav24',
  onProgress: (p: number) => void, signal?: AbortSignal,
): Promise<void> {
  const info = await probe(input);
  if (!info.ok) throw new Error(info.error === 'FILE_MISSING' ? 'Không tìm thấy file' : `File lỗi: ${info.error}`);
  if (!info.hasAudio) throw new Error('NO_AUDIO');
  const tmp = output + '.part' + path.extname(output);
  const args = [
    '-hide_banner', '-nostdin', '-y', '-i', input, '-vn', '-sn', '-dn', '-map', '0:a:0', '-map_metadata', '0',
    '-ar', '48000', '-ac', String(Math.min(2, info.channels || 2)), ...codecArgs(format),
    '-progress', 'pipe:1', '-nostats', tmp,
  ];
  let buf = '';
  const r = await run(bins.ffmpeg, args, {
    signal, keepStdout: false,
    onStdout: (b) => {
      buf += b.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const l of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(l);
        if (m && info.duration > 0) onProgress(Math.min(0.999, parseInt(m[1], 10) / 1e6 / info.duration));
      }
    },
  });
  if (signal?.aborted) {
    fs.rmSync(tmp, { force: true });
    throw new Error('CANCELLED');
  }
  if (r.code !== 0) {
    fs.rmSync(tmp, { force: true });
    throw new Error(r.stderr.trim().split('\n').pop() || 'CONVERT_FAILED');
  }
  fs.renameSync(tmp, output);
  onProgress(1);
}

export async function detectSilence(file: string, thresholdDb: number, minDur = 0.3): Promise<{ start: number; end: number | null }[]> {
  const r = await run(bins.ffmpeg, [
    '-hide_banner', '-nostdin', '-i', file, '-vn', '-map', '0:a:0',
    '-af', `silencedetect=noise=${thresholdDb}dB:d=${minDur}`, '-f', 'null', '-',
  ], { keepStdout: false });
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').pop() || 'SILENCE_FAILED');
  const out: { start: number; end: number | null }[] = [];
  for (const line of r.stderr.split('\n')) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (s) out.push({ start: Math.max(0, parseFloat(s[1])), end: null });
    const e = /silence_end:\s*([\d.]+)/.exec(line);
    if (e && out.length) out[out.length - 1].end = parseFloat(e[1]);
  }
  return out;
}

/** Non-destructive processing: always writes a NEW file, never touches the input. */
export async function processAudio(input: string, output: string, o: ProcessOptions): Promise<void> {
  const info = await probe(input);
  if (!info.ok || !info.hasAudio) throw new Error('File không có âm thanh hoặc bị lỗi');
  let start = Math.max(0, o.trimStart || 0);
  let end = Math.max(start, info.duration - Math.max(0, o.trimEnd || 0));
  if (o.removeLeadingSilence || o.removeTrailingSilence) {
    const sil = await detectSilence(input, o.silenceThresholdDb || -50);
    if (o.removeLeadingSilence) {
      const lead = sil.find((s) => s.start <= 0.05);
      if (lead?.end) start = Math.max(start, lead.end);
    }
    if (o.removeTrailingSilence) {
      const tail = sil.find((s) => s.end == null || s.end >= info.duration - 0.05);
      if (tail && tail.start > start) end = Math.min(end, tail.start);
    }
  }
  if (end - start < 0.2) throw new Error('Đoạn còn lại quá ngắn sau khi cắt');
  const len = end - start;
  const filters: string[] = [];
  if (o.fadeIn > 0) filters.push(`afade=t=in:st=0:d=${Math.min(o.fadeIn, len).toFixed(3)}`);
  if (o.fadeOut > 0) {
    const d = Math.min(o.fadeOut, len);
    filters.push(`afade=t=out:st=${(len - d).toFixed(3)}:d=${d.toFixed(3)}`);
  }
  if (o.normalize) {
    // pass 1: measure the trimmed segment
    const m = await run(bins.ffmpeg, [
      '-hide_banner', '-nostdin', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', input, '-vn', '-map', '0:a:0',
      '-af', `loudnorm=I=${o.targetLufs}:TP=-1.0:LRA=11:print_format=json`, '-f', 'null', '-',
    ], { keepStdout: false });
    const jm = /\{[\s\S]*?"input_i"[\s\S]*?\}/.exec(m.stderr);
    if (m.code !== 0 || !jm) throw new Error('Không đo được độ lớn (LUFS)');
    const j = JSON.parse(jm[0]);
    filters.push(
      `loudnorm=I=${o.targetLufs}:TP=-1.0:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`,
    );
  }
  const fmt: 'mp3' | 'wav24' = extOf(output) === 'mp3' ? 'mp3' : 'wav24';
  const args = ['-hide_banner', '-nostdin', '-y', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', input, '-vn', '-map', '0:a:0'];
  if (filters.length) args.push('-af', filters.join(','));
  args.push('-ar', '48000', ...codecArgs(fmt), output);
  const r = await run(bins.ffmpeg, args, { keepStdout: false });
  if (r.code !== 0) {
    fs.rmSync(output, { force: true });
    throw new Error(r.stderr.trim().split('\n').pop() || 'PROCESS_FAILED');
  }
}
