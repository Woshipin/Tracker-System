/**
 * 文件说明：Tracker System App 一键联动启动脚本（直接在当前 VS Code 终端内同时运行 AI-Python 8001、Backend 5000 与 Frontend 3000）
 * 用法：node dev.js 或 npm run dev（可选 --no-ai 仅启动 Backend + Frontend）
 * 停止：Ctrl + C
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const skipAi = process.argv.includes('--no-ai');

// 1. 解析 Python 虚拟环境路径（优先使用 ai-fine-tuning/.venv）
const aiDir = path.join(__dirname, 'ai-fine-tuning');
const venvPy = isWin
  ? path.join(aiDir, '.venv', 'Scripts', 'python.exe')
  : path.join(aiDir, '.venv', 'bin', 'python');
const pythonCmd = fs.existsSync(venvPy) ? venvPy : isWin ? 'python' : 'python3';

const services = [
  ...(!skipAi
    ? [
        {
          name: 'AI-PYTHON',
          color: '\x1b[35m',
          cmd: pythonCmd,
          args: ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8001'],
          cwd: aiDir,
        },
      ]
    : []),
  {
    name: 'BACKEND',
    color: '\x1b[36m',
    cmd: npmCmd,
    args: ['run', 'dev'],
    cwd: path.join(__dirname, 'backend'),
  },
  {
    name: 'FRONTEND',
    color: '\x1b[32m',
    cmd: npmCmd,
    args: ['run', 'dev'],
    cwd: path.join(__dirname, 'frontend'),
  },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixStream(stream, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        process.stdout.write(`${color}[${label}]${reset} ${line}\n`);
      }
    }
  });
}

function stopAll() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping AI-Python, Backend, and Frontend...');
  for (const child of children) {
    if (!child.pid) continue;
    if (isWin) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {}
    }
  }
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

console.log(
  `Starting Tracker System App in VS Code terminal (${skipAi ? 'Backend :5000 + Frontend :3000' : 'AI-Python :8001 + Backend :5000 + Frontend :3000'})... Press Ctrl+C to stop all.\n`
);

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    shell: isWin && svc.cmd.endsWith('.cmd'),
    env: process.env,
    detached: !isWin,
  });

  children.push(child);
  prefixStream(child.stdout, svc.name, svc.color);
  prefixStream(child.stderr, svc.name, '\x1b[33m');

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${svc.color}[${svc.name}]${reset} exited with code ${code}`);
    }
  });
}
