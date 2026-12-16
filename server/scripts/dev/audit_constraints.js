const fs = require('fs');
const path = require('path');
const { registry } = require('./services/constraintRegistry');

const pythonConstraintsFile = path.join(__dirname, '../scheduler/core/constraints.py');

let pythonCode = '';
try {
  pythonCode = fs.readFileSync(pythonConstraintsFile, 'utf8');
} catch (err) {
  // Try to find the file or just use main.py where constraints are defined
  const mainFile = path.join(__dirname, '../scheduler/main.py');
  if (fs.existsSync(mainFile)) {
    pythonCode = fs.readFileSync(mainFile, 'utf8');
  } else {
    console.error("Could not find Python scheduler code");
    process.exit(1);
  }
}

console.log('--- Constraint Coverage Audit ---');
console.log('Code | Types | Python Impl Present | Supported');

for (const [code, def] of Object.entries(registry)) {
  const hasImpl = pythonCode.includes(def.schedulerImplementation) || pythonCode.includes(`'${code}'`);
  console.log(`${code} | ${def.allowedTypes.join(',')} | ${hasImpl ? 'YES' : 'NO'} | ${hasImpl ? 'YES' : 'UNSUPPORTED_CONSTRAINT'}`);
}
