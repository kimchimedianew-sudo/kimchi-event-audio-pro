import path from 'node:path';
import crypto from 'node:crypto';
import type { ConvertJob } from '../shared/types';
import { convert, probe } from './ffmpeg';
import { uniquePath, type Store } from './store';

/** Sequential FFmpeg conversion queue (one job at a time, low priority) so live playback is never disturbed. */
export class JobQueue {
  jobs: ConvertJob[] = [];
  private running = false;
  private controllers = new Map<string, AbortController>();

  constructor(private store: Store, private emit: (jobs: ConvertJob[]) => void, private onChanged: (what: 'cues' | 'library') => void) {}

  enqueue(items: Pick<ConvertJob, 'input' | 'format' | 'addToProjectId' | 'replaceCueId' | 'addToLibrary' | 'categoryIds'>[]): ConvertJob[] {
    const created = items.map((it) => {
      const ext = it.format === 'mp3' ? '.mp3' : '.wav';
      const base = path.basename(it.input, path.extname(it.input));
      const job: ConvertJob = {
        id: crypto.randomUUID(), input: it.input, output: uniquePath(this.store.dirs.mediaDir, base + ext), format: it.format,
        status: 'queued', progress: 0, addToProjectId: it.addToProjectId ?? null, replaceCueId: it.replaceCueId ?? null,
        addToLibrary: !!it.addToLibrary, categoryIds: it.categoryIds ?? [],
      };
      return job;
    });
    this.jobs.push(...created);
    this.emit(this.jobs);
    void this.pump();
    return created;
  }

  cancel(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    if (j.status === 'queued') j.status = 'cancelled';
    this.controllers.get(id)?.abort();
    this.emit(this.jobs);
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
    this.emit(this.jobs);
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const job = this.jobs.find((j) => j.status === 'queued');
        if (!job) break;
        job.status = 'running';
        this.emit(this.jobs);
        const ac = new AbortController();
        this.controllers.set(job.id, ac);
        let last = 0;
        try {
          // reserve the output name now so parallel imports cannot collide
          job.output = uniquePath(this.store.dirs.mediaDir, path.basename(job.output));
          await convert(job.input, job.output, job.format, (p) => {
            job.progress = p;
            const now = Date.now();
            if (now - last > 250) {
              last = now;
              this.emit(this.jobs);
            }
          }, ac.signal);
          job.progress = 1;
          await this.afterDone(job);
          job.status = 'done';
        } catch (e: any) {
          job.status = e.message === 'CANCELLED' ? 'cancelled' : 'error';
          job.error = e.message === 'NO_AUDIO' ? 'Video không có âm thanh' : e.message;
          if (job.replaceCueId) {
            try {
              this.store.updateCue(job.replaceCueId, { tech_note: `[Lỗi chuyển đổi] ${job.error}` } as any);
              this.onChanged('cues');
            } catch {
              /* cue deleted meanwhile */
            }
          }
        } finally {
          this.controllers.delete(job.id);
          this.emit(this.jobs);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async afterDone(job: ConvertJob) {
    const info = await probe(job.output);
    const name = path.basename(job.input);
    if (job.replaceCueId) {
      const c = this.store.getCue(job.replaceCueId);
      if (c) {
        this.store.updateCue(c.id, {
          file_path: job.output, source_path: c.source_path || job.input, needs_conversion: 0, duration: info.duration,
          original_name: c.original_name || name,
        });
        this.onChanged('cues');
      }
    } else if (job.addToProjectId) {
      this.store.insertCue({
        project_id: job.addToProjectId, title: path.basename(job.input, path.extname(job.input)), file_path: job.output,
        source_path: job.input, original_name: name, duration: info.duration,
      });
      this.onChanged('cues');
    }
    if (job.addToLibrary) {
      this.store.insertTrack({
        title: info.title || path.basename(job.input, path.extname(job.input)), artist: info.artist, file_path: job.output,
        original_path: job.input, original_name: name, duration: info.duration,
      }, job.categoryIds ?? []);
      this.onChanged('library');
    }
  }
}
