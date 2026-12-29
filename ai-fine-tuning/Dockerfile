# 文件说明：Python FastAPI AI 微服务生产容器镜像构建文件（适配 Google Cloud Run）
FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# 1. 安装 Python 依赖
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# 2. 复制 AI 微服务源码与数据集
COPY app ./app
COPY dataset ./dataset

# 3. 兼容 Cloud Run 动态注入的 PORT 环境变量（默认 8080）
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
