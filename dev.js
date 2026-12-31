/**
 * 文件说明：Tracker System App 一键联动启动脚本（直接在当前 VS Code 终端内同时运行 AI-Python 8001、Backend 5000 与 Frontend 3000）
 * 用法：node dev.js 或 npm run dev（可选 --no-ai 仅启动 Backend + Frontend）
 * 停止：Ctrl + C
 */

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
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

function resolveAdbExecutable() {
  const candidates = [];
  if (isWin) {
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'));
    }
    if (process.env.ANDROID_HOME) {
      candidates.push(path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe'));
    }
    candidates.push('adb.exe');
  } else {
    if (process.env.ANDROID_HOME) {
      candidates.push(path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb'));
    }
    candidates.push(path.join(os.homedir(), 'Library', 'Android', 'sdk', 'platform-tools', 'adb'));
    candidates.push(path.join(os.homedir(), 'Android', 'Sdk', 'platform-tools', 'adb'));
    candidates.push('adb');
  }
  return candidates.find((p) => !path.isAbsolute(p) || fs.existsSync(p)) || null;
}

/**
 * 自动为已连接的 Android 真机/设备映射 localhost:5000（及 8001），让真机 App 可直接访问电脑本地后端。
 * 若未安装 adb 或未连接手机，会静默跳过，不影响本地 Web/Backend 启动。
 */
function setupAndroidUsbPortReverse() {
  const adbExe = resolveAdbExecutable();
  if (!adbExe) return;

  execFile(adbExe, ['devices'], { timeout: 4000 }, (err, stdout) => {
    if (err || !stdout) return;
    const serials = stdout
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((parts) => parts.length >= 2 && parts[1] === 'device')
      .map((parts) => parts[0]);

    if (serials.length === 0) {
      process.stdout.write('\x1b[34m[ADB]\x1b[0m No physical Android device detected (skipping tcp:5000 reverse).\n');
      return;
    }

    for (const serial of serials) {
      execFile(adbExe, ['-s', serial, 'reverse', 'tcp:5000', 'tcp:5000'], { timeout: 4000 }, (revErr) => {
        if (revErr) {
          process.stdout.write(`\x1b[33m[ADB]\x1b[0m Failed to reverse tcp:5000 on ${serial}: ${revErr.message}\n`);
        } else {
          process.stdout.write(`\x1b[34m[ADB]\x1b[0m Port reverse active on ${serial}: device 127.0.0.1:5000 -> host localhost:5000\n`);
        }
      });
    }
  });
}

console.log(
  `Starting Tracker System App in VS Code terminal (${skipAi ? 'Backend :5000 + Frontend :3000' : 'AI-Python :8001 + Backend :5000 + Frontend :3000'})... Press Ctrl+C to stop all.\n`
);

setupAndroidUsbPortReverse();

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
