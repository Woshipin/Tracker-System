# 文件说明：Python FastAPI AI 微服务生产容器镜像构建文件（适配 Google Cloud Run，非 root 最小权限运行 + 健康检查）
FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# 1. 创建非 root 最小权限运行用户（降低容器逃逸安全风险）
RUN useradd --create-home --shell /usr/sbin/nologin appuser

# 2. 安装 Python 依赖
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# 3. 复制 AI 微服务源码与数据集并移交归属权
COPY --chown=appuser:appuser app ./app
COPY --chown=appuser:appuser dataset ./dataset

# 4. 切换为非 root 用户运行
USER appuser

# 5. 容器级健康检查（零额外系统依赖，直接使用 Python 标准库）
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.getenv(\"PORT\", \"8080\")}/health', timeout=3)" || exit 1

# 6. 兼容 Cloud Run 动态注入的 PORT 环境变量（默认 8080）
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
