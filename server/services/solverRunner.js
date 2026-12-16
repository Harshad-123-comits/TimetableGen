const { spawn } = require('child_process');
const solverQueue = require('./solverQueue');
const { getPythonExecutable, getSchedulerScriptPath } = require('../config/python');

/**
 * Runs the Python OR-Tools CP-SAT solver in a child process and parses JSON output.
 */
function runSolverChildProcess(schedulerInput, job = null, scriptPathOverride = null) {
  const pythonExe = getPythonExecutable();
  const scriptPath = scriptPathOverride || getSchedulerScriptPath();
  const inputString = JSON.stringify(schedulerInput);

  return new Promise((resolve, reject) => {
    const pythonProcess = spawn(pythonExe, [scriptPath]);
    if (job) job.childProcess = pythonProcess;
    solverQueue.registerChild(pythonProcess);

    let stdoutData = '';
    let stderrData = '';
    let isTimeout = false;

    const timeout = setTimeout(() => {
      isTimeout = true;
      pythonProcess.kill('SIGTERM');
    }, 120000);

    pythonProcess.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });
    pythonProcess.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    pythonProcess.stdin.write(inputString);
    pythonProcess.stdin.end();

    pythonProcess.on('error', (err) => {
      clearTimeout(timeout);
      const e = new Error('Solver process failed to start');
      e.statusCode = 500;
      e.diagnostics = [{ code: 'SCHEDULER_PROCESS_ERROR', message: err.message }];
      reject(e);
    });

    pythonProcess.on('close', (code) => {
      clearTimeout(timeout);
      if (job && job.cancelRequested) {
        const e = new Error('Cancelled by user');
        e.statusCode = 499;
        return reject(e);
      }
      if (isTimeout) {
        const e = new Error('Solver timed out');
        e.statusCode = 504;
        e.diagnostics = [{ code: 'SCHEDULER_TIMEOUT', message: 'Solver exceeded 2-minute time limit.' }];
        return reject(e);
      }
      if (code !== 0 && !stdoutData.trim()) {
        const e = new Error('Solver failed');
        e.statusCode = 500;
        e.diagnostics = [{ code: 'SCHEDULER_RUNTIME_ERROR', message: stderrData }];
        return reject(e);
      }
      try {
        resolve(JSON.parse(stdoutData));
      } catch (parseError) {
        const e = new Error('Validation/Parse error');
        e.statusCode = 500;
        e.diagnostics = [{ code: 'SCHEDULER_RUNTIME_ERROR', message: parseError.message }];
        reject(e);
      }
    });
  });
}

module.exports = { runSolverChildProcess };
