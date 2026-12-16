const crypto = require('crypto');

const MAX_CONCURRENT_SOLVES = Math.max(1, Number(process.env.MAX_CONCURRENT_SOLVES || 2));
const MAX_QUEUED_JOBS = Math.max(5, Number(process.env.MAX_QUEUED_JOBS || 25));
const JOB_TTL_MS = 30 * 60 * 1000;

class SolverQueue {
  constructor() {
    this.activeCount = 0;
    this.queue = [];
    this.activeChildren = new Set();
    this.jobs = new Map();
  }

  getStats() {
    return {
      activeSolves: this.activeCount,
      queuedSolves: this.queue.length,
      maxConcurrent: MAX_CONCURRENT_SOLVES,
    };
  }

  registerChild(child) {
    this.activeChildren.add(child);
    const cleanup = () => this.activeChildren.delete(child);
    child.once('close', cleanup);
    child.once('error', cleanup);
    return cleanup;
  }

  killAllChildren() {
    for (const child of this.activeChildren) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore already exited
      }
    }
    this.activeChildren.clear();

    // Reject any queued items waiting to start
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (item.job) {
        item.job.status = 'CANCELLED';
        item.job.error = 'Server shutting down';
      }
      item.reject(new Error('Server shutting down'));
    }
  }

  _pump() {
    while (this.activeCount < MAX_CONCURRENT_SOLVES && this.queue.length > 0) {
      const item = this.queue.shift();
      if (item.job && item.job.status === 'CANCELLED') {
        continue;
      }

      this.activeCount += 1;
      if (item.job) {
        item.job.status = 'RUNNING';
        item.job.progress = 25;
        item.job.startedAt = new Date().toISOString();
      }

      Promise.resolve()
        .then(() => item.task(item.job))
        .then((res) => {
          if (item.job && item.job.status !== 'CANCELLED') {
            item.job.status = 'COMPLETED';
            item.job.progress = 100;
            item.job.result = res;
            item.job.completedAt = new Date().toISOString();
          }
          item.resolve(res);
        })
        .catch((err) => {
          if (item.job && item.job.status !== 'CANCELLED') {
            item.job.status = 'FAILED';
            item.job.error = err.message || 'Solver failed';
            item.job.diagnostics = err.diagnostics || [];
            item.job.statusCode = err.statusCode || 500;
            item.job.completedAt = new Date().toISOString();
          }
          item.reject(err);
        })
        .finally(() => {
          this.activeCount -= 1;
          this._pump();
        });
    }
  }

  runQueued(task) {
    if (this.queue.length >= MAX_QUEUED_JOBS) {
      const err = new Error('Solver queue is full. Please try again shortly.');
      err.statusCode = 503;
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject, job: null });
      this._pump();
    });
  }

  enqueueJob(task, ownerId = null) {
    if (this.queue.length >= MAX_QUEUED_JOBS) {
      const err = new Error('Solver queue is full. Please try again shortly.');
      err.statusCode = 503;
      throw err;
    }

    const jobId = crypto.randomUUID();
    const job = {
      id: jobId,
      ownerId: ownerId ? String(ownerId) : null,
      status: 'QUEUED',
      progress: 5,
      createdAt: new Date().toISOString(),
      result: null,
      error: null,
      diagnostics: [],
      cancelRequested: false,
      childProcess: null,
    };

    this.jobs.set(jobId, job);
    const ttlTimer = setTimeout(() => this.jobs.delete(jobId), JOB_TTL_MS);
    if (ttlTimer.unref) ttlTimer.unref();

    const promise = new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject, job });
      this._pump();
    });
    // Prevent unhandled rejection when caller polls GET /jobs/:id
    promise.catch(() => {});

    return job;
  }

  getJob(jobId) {
    return this.jobs.get(jobId) || null;
  }

  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status)) {
      return job;
    }
    job.cancelRequested = true;
    job.status = 'CANCELLED';
    job.error = 'Cancelled by user';
    job.completedAt = new Date().toISOString();
    if (job.childProcess) {
      try {
        job.childProcess.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    return job;
  }
}

module.exports = new SolverQueue();
