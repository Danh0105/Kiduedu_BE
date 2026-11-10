// ecosystem.config.js
module.exports = {
  apps: [
    {
      name: "kiduedu-be",
      cwd: "/var/www/kidoedu/be",
      script: "dist/src/main.js",

      interpreter: "/usr/bin/node",

      instances: 1,              // ❗ KHUYẾN NGHỊ: 1 instance cho Bull
      exec_mode: "fork",         // ❗ Tránh race condition queue

      node_args: [
        "-r", "/var/www/kidoedu/be/dist/scripts/crypto-polyfill.js",
        "--enable-source-maps"
      ],

      watch: false,
      time: true,
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",

      error_file: "/var/www/kidoedu/be/logs/kiduedu-be-error.log",
      out_file: "/var/www/kidoedu/be/logs/kiduedu-be-out.log",

      // ✅ LOAD .env
      env_file: "/var/www/kidoedu/be/.env",

      env: {
        NODE_ENV: "production",
        PORT: "3000",

        // ✅ FIX CỨNG REDIS
        REDIS_HOST: "127.0.0.1",
        REDIS_PORT: "6379",

        // ❌ TUYỆT ĐỐI KHÔNG CÓ
        REDIS_URL: "",
      },

      autorestart: true,
      restart_delay: 2000,
    },
  ],
};
