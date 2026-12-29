# 文件说明：Node.js Express 后端生产容器镜像构建文件（适配 Google Cloud Run）
FROM node:20-alpine

WORKDIR /app

# 1. 仅安装生产依赖，缩小镜像体积并加快冷启动
COPY package*.json ./
RUN npm ci --omit=dev

# 2. 复制后端源码并确保日志目录可写
COPY src ./src
RUN mkdir -p /app/logs

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "src/server.js"]
