const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

/**
 * Resolves the Python executable path, honouring process.env.PYTHON_EXECUTABLE everywhere.
 */
function getPythonExecutable() {
  if (process.env.PYTHON_EXECUTABLE && process.env.PYTHON_EXECUTABLE.trim()) {
    return process.env.PYTHON_EXECUTABLE.trim();
  }
  return process.platform === 'win32'
    ? path.join(__dirname, '../../scheduler/venv/Scripts/python.exe')
    : path.join(__dirname, '../../scheduler/venv/bin/python');
}

function getSchedulerScriptPath() {
  return path.join(__dirname, '../../scheduler/main.py');
}

/**
 * Verifies that the configured Python executable and OR-Tools solver module are available.
 */
async function checkSolverHealth() {
  const pythonExe = getPythonExecutable();
  const scriptPath = getSchedulerScriptPath();

  if (!fs.existsSync(scriptPath)) {
    return { available: false, reason: 'scheduler/main.py not found' };
  }

  // If pythonExe is a filesystem path (contains / or \), verify it exists
  if ((pythonExe.includes('/') || pythonExe.includes('\\')) && !fs.existsSync(pythonExe)) {
    return { available: false, reason: `Python executable not found at ${pythonExe}` };
  }

  try {
    await execFileAsync(pythonExe, ['-c', 'import ortools.sat.python.cp_model, pydantic'], {
      timeout: 5000,
    });
    return { available: true };
  } catch (err) {
    return { available: false, reason: err.message };
  }
}

module.exports = {
  getPythonExecutable,
  getSchedulerScriptPath,
  checkSolverHealth,
};
