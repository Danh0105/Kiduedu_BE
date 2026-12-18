// src/main.ts
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import 'dotenv/config';
import 'reflect-metadata';
import { join } from 'path';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // 👉 Trust proxy (BẮT BUỘC khi dùng Nginx + HTTPS)
  app.set('trust proxy', 1);

  // 👉 Serve static uploads
  app.useStaticAssets(join(process.cwd(), 'public', 'uploads'), {
    prefix: '/uploads',
  });

  // 👉 Validation global
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  // ================================
  // 🔐 CORS FULL OPTION
  // ================================
  const whitelist = [
    'https://kidoedu.edu.vn',
    'https://www.kidoedu.edu.vn',
    'https://teacher.kidoedu.vn',
    'https://kidoedu.vn',
    'https://www.kidoedu.vn',
    'https://store.kidoedu.edu.vn', // trang chủ cửa hàng (Kidoedu_Store)
    'https://admin.kidoedu.edu.vn', // trang quản trị (Kidoedu_Admin)
    'https://sales.kidoedu.edu.vn', // trang sale (Kidoedu_Sales)
    'https://manufacturing.kidoedu.edu.vn', // trang sản xuất (Kidoedu_Manufacturing)
    'http://localhost:5173', // Kidoedu_Store dev (vite)
    'http://localhost:3002',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3003',
  ];

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);

      if (whitelist.includes(origin)) {
        return callback(null, true);
      }

      console.error('❌ Blocked by CORS:', origin);
      return callback(new Error('Not allowed by CORS'));
    },

    credentials: true,

    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    maxAge: 86400,
  });

  const port = process.env.PORT || 3006;
  await app.listen(port, '0.0.0.0');

  console.log(`🚀 BE running on port ${port}`);
}
bootstrap();
