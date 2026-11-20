import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma.service';
import { createPrismaMock } from './prisma.mock';

describe('MiniShopStore API (e2e)', () => {
  let app: INestApplication;
  let adminToken = '';
  const prismaMock = createPrismaMock();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health returns the service status', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('ok');
        expect(body.service).toBe('minishopstore-api');
      });
  });

  it('POST /api/auth/register creates a customer and returns a JWT', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'New Student',
        email: 'NEW@student.com',
        password: 'Password123!',
      })
      .expect(201);

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.tokenType).toBe('Bearer');
    expect(response.body.user).toMatchObject({
      name: 'New Student',
      email: 'new@student.com',
      role: 'customer',
      isActive: true,
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
  });

  it('POST /api/auth/login returns a JWT for valid credentials', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'ADMIN@example.com', password: 'Password123!' })
      .expect(201);

    expect(response.body.accessToken).toEqual(expect.any(String));
    adminToken = response.body.accessToken;
    expect(response.body.user).toMatchObject({
      email: 'admin@example.com',
      role: 'admin',
    });
  });

  it('POST /api/auth/login rejects invalid credentials', () => {
    return request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'WrongPass123!' })
      .expect(401);
  });

  it('GET /api/products returns seeded products', () => {
    return request(app.getHttpServer())
      .get('/api/products')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toHaveLength(3);
        expect(body[0]).toHaveProperty('name', 'Wireless Headphones');
      });
  });

  it('POST /api/products validates input and creates a product', () => {
    return request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Desk Lamp',
        description: 'A small lamp for a study desk.',
        price: 22.99,
        category: 'home',
        stock: 10,
      })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: 4,
          name: 'Desk Lamp',
          price: 22.99,
          category: 'home',
          stock: 10,
        });
        expect(body).toHaveProperty('createdAt');
      });
  });

  it('POST /api/products rejects invalid input with field details', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'X', price: -1, category: 'home', stock: -5 });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Validation failed');
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'price' }),
        expect.objectContaining({ field: 'stock' }),
      ]),
    );
  });

  it('GET /api/products/:id returns 404 for an unknown product', () => {
    return request(app.getHttpServer()).get('/api/products/999').expect(404);
  });

  it('GET /api/users returns seeded users', () => {
    return request(app.getHttpServer())
      .get('/api/users')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toHaveLength(3);
        expect(body[0]).toMatchObject({
          name: 'Alice Customer',
          email: 'alice@example.com',
          role: 'customer',
        });
      });
  });

  it('POST /api/users creates a customer and lowercases the email', () => {
    return request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bob Student', email: 'BOB@example.com' })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: 4,
          name: 'Bob Student',
          email: 'bob@example.com',
          role: 'customer',
          isActive: true,
        });
      });
  });

  it('POST /api/users rejects duplicate emails', () => {
    return request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Another Alice', email: 'ALICE@example.com' })
      .expect(409);
  });

  it('POST /api/products requires an admin JWT', () => {
    return request(app.getHttpServer())
      .post('/api/products')
      .send({ name: 'Unsafe Product', price: 10, category: 'home', stock: 1 })
      .expect(401);
  });

  it('POST /api/users rejects self-assigned admin roles', () => {
    return request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Unsafe Admin',
        email: 'unsafe@example.com',
        role: 'admin',
      })
      .expect(400);
  });
});
