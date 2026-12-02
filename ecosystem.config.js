// PM2 cho production (VPS): repo ở /var/www/kidoedu/be/be, chạy dist/main.js.
// Bình thường deploy bằng `bash deploy.sh` (pm2 restart). File này chỉ dùng khi tạo mới process:
//   pm2 start ecosystem.config.js --only kiduedu-be && pm2 save
// .env được ConfigModule đọc từ cwd; env dưới đây ưu tiên hơn .env.
module.exports = {
  apps: [
    {
      name: 'kiduedu-be',
      cwd: '/var/www/kidoedu/be/be',
      script: 'dist/main.js',
      interpreter: 'node',
      instances: 1, // 1 instance cho BullMQ (tránh race queue)
      exec_mode: 'fork',
      node_args: ['--enable-source-maps'],
      watch: false,
      time: true,
      merge_logs: true,
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        REDIS_HOST: '127.0.0.1',
        REDIS_PORT: '6379',
      },
      autorestart: true,
      restart_delay: 2000,
    },
  ],
};
