const { spawn } = require('child_process');
const solverQueue = require('./solverQueue');
const logger = require('../utils/logger');
const { getPythonExecutable, getSchedulerScriptPath } = require('../config/python');

/**
 * Runs the Python OR-Tools CP-SAT solver in a child process and parses JSON output.
 */
function runSolverChildProcess(schedulerInput, job = null, scriptPathOverride = null) {
  const pythonExe = getPythonExecutable();
  const scriptPath = scriptPathOverride || getSchedulerScriptPath();
  const inputString = JSON.stringify(schedulerInput);

  const timeLimitSec = Math.max(0.05, Number(schedulerInput?.timeLimitSeconds) || 120);
  const timeoutMarginMs = Math.max(0, Number(process.env.SOLVER_TIMEOUT_MARGIN_MS ?? 15000));
  const killTimeoutMs = Math.ceil(timeLimitSec * 1000 + timeoutMarginMs);

  const maxStdoutBytes = Number(process.env.MAX_SOLVER_OUTPUT_BYTES || 10 * 1024 * 1024);
  const maxStderrBytes = Number(process.env.MAX_SOLVER_STDERR_BYTES || 1024 * 1024);

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const pythonProcess = spawn(pythonExe, [scriptPath]);
    if (job) job.childProcess = pythonProcess;
    solverQueue.registerChild(pythonProcess);

    let stdoutData = '';
    let stderrData = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let isTimeout = false;
    let outputExceeded = false;

    const timeout = setTimeout(() => {
      isTimeout = true;
      try {
        pythonProcess.kill('SIGTERM');
      } catch {
        // process may have exited already
      }
    }, killTimeoutMs);

    pythonProcess.stdout.on('data', (data) => {
      const chunkBytes = Buffer.byteLength(data);
      stdoutBytes += chunkBytes;
      if (stdoutBytes > maxStdoutBytes) {
        outputExceeded = true;
        clearTimeout(timeout);
        try {
          pythonProcess.kill('SIGTERM');
        } catch {
          // ignore
        }
        const e = new Error('Solver output exceeded size limit');
        e.statusCode = 500;
        e.diagnostics = [
          { code: 'SOLVER_OUTPUT_EXCEEDED', message: 'Solver output exceeded maximum size limit.' },
        ];
        return finishReject(e);
      }
      stdoutData += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      const chunkBytes = Buffer.byteLength(data);
      stderrBytes += chunkBytes;
      if (stderrBytes <= maxStderrBytes) {
        stderrData += data.toString();
      }
    });

    pythonProcess.stdin.on('error', (stdinErr) => {
      // Early child exit closes the pipe before large JSON writes complete (EPIPE/EOF).
      logger.warn({ code: stdinErr?.code }, 'Solver stdin stream error');
    });

    try {
      pythonProcess.stdin.write(inputString);
      pythonProcess.stdin.end();
    } catch (writeErr) {
      logger.warn({ code: writeErr?.code }, 'Solver stdin write failed');
    }

    pythonProcess.on('error', (err) => {
      clearTimeout(timeout);
      logger.error({ err }, 'Solver process failed to spawn');
      const e = new Error('Solver process failed to start');
      e.statusCode = 500;
      e.diagnostics = [
        { code: 'SCHEDULER_PROCESS_ERROR', message: 'Unable to start the scheduling solver process.' },
      ];
      finishReject(e);
    });

    pythonProcess.on('close', (code) => {
      clearTimeout(timeout);
      if (settled || outputExceeded) return;

      if (job && job.cancelRequested) {
        const e = new Error('Cancelled by user');
        e.statusCode = 499;
        return finishReject(e);
      }
      if (isTimeout) {
        const e = new Error('Solver timed out');
        e.statusCode = 504;
        e.diagnostics = [
          { code: 'SCHEDULER_TIMEOUT', message: `Solver exceeded ${timeLimitSec}s time limit.` },
        ];
        return finishReject(e);
      }
      if (code !== 0 && !stdoutData.trim()) {
        logger.error({ exitCode: code, stderr: stderrData.slice(0, 2000) }, 'Solver runtime failure');
        const e = new Error('Solver failed');
        e.statusCode = 500;
        e.diagnostics = [
          { code: 'SCHEDULER_RUNTIME_ERROR', message: 'Scheduling solver failed during execution.' },
        ];
        return finishReject(e);
      }
      try {
        finishResolve(JSON.parse(stdoutData));
      } catch (parseError) {
        logger.error({ err: parseError, stderr: stderrData.slice(0, 2000) }, 'Solver JSON parse failure');
        const e = new Error('Solver returned invalid response');
        e.statusCode = 500;
        e.diagnostics = [
          { code: 'SCHEDULER_RUNTIME_ERROR', message: 'Scheduling solver returned an invalid response.' },
        ];
        finishReject(e);
      }
    });
  });
}

module.exports = { runSolverChildProcess };
