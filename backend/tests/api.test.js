/**
 * Automated API tests for milestones 1 and 2.
 * Run: npm test   (backend must NOT need to be running; the test starts its own server)
 *
 * The tests use the database in .env. They create their own shops and users with random
 * names and delete them at the end, so your demo data is left as it was.
 */
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const prisma = require('../src/db');
const { sha256 } = require('../src/utils/ids');

let server;
let base;
const run = Math.floor(Math.random() * 1e6).toString().padStart(6, '0');
// Unique phone numbers for this run: 0333 + run id + one digit.
const phoneFor = (n) => `0333${run}${n}`;
const createdUserPhones = [];

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const shopInput = (n, overrides = {}) => ({
  name: `Test Repair ${run}-${n}`,
  businessRegNo: `TST-${run}-${n}`,
  phone: phoneFor(n),
  email: `shop${n}-${run}@test.local`,
  address: `${n} Test Street`,
  city: 'Testville',
  ...overrides,
});

const adminInput = (n, overrides = {}) => ({
  fullName: `Admin ${n}`,
  phone: phoneFor(n + 3),
  email: `admin${n}-${run}@test.local`,
  password: 'Secret123',
  ...overrides,
});

async function registerShop(n) {
  const admin = adminInput(n);
  createdUserPhones.push(admin.phone);
  const res = await call('POST', '/shops/register', { body: { shop: shopInput(n), admin } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  // Remove everything this run created (children first because of foreign keys).
  const shops = await prisma.shop.findMany({ where: { email: { endsWith: `-${run}@test.local` } } });
  const shopIds = shops.map((s) => s.id);
  const users = await prisma.user.findMany({
    where: { OR: [{ phone: { startsWith: `+92333${run}` } }, { phone: { startsWith: '+44740012' } }, { email: { endsWith: `-${run}@test.local` } }] },
  });
  const userIds = users.map((u) => u.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ shopId: { in: shopIds } }, { actorId: { in: userIds } }] } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.shopMember.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  server.close();
});

test('health check reports the database is up', async () => {
  const res = await call('GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'up');
});

test('register a shop: creates shop, admin and membership, and signs in', async () => {
  const s = await registerShop(1);
  assert.match(s.shop.shopCode, /^SHP-[0-9A-Z]{6}$/);
  assert.deepEqual(s.activeShop.roles, ['SHOP_ADMIN', 'FRONT_DESK']);
  assert.equal(s.activeShop.isAdmin, true);
  assert.equal(s.shop.primaryAdminId, s.user.id);
  assert.ok(s.accessToken && s.refreshToken);

  const me = await call('GET', '/shops/me', { token: s.accessToken });
  assert.equal(me.status, 200);
  assert.equal(me.body.staffCount.active, 1);
});

test('login works with phone in any format and with email', async () => {
  const admin = adminInput(1);
  const intl = `+92 ${admin.phone.slice(1, 4)} ${admin.phone.slice(4)}`;
  for (const identifier of [admin.phone, intl, admin.email.toUpperCase()]) {
    const res = await call('POST', '/auth/login', { body: { identifier, password: admin.password } });
    assert.equal(res.status, 200, `login with ${identifier}`);
  }
  const wrong = await call('POST', '/auth/login', { body: { identifier: admin.phone, password: 'Wrong1234' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.message, 'Phone/email or password is incorrect.');
});

test('phone numbers: stored in international format, checked per country', async () => {
  const admin = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;
  // Local Pakistani input is stored as +92...
  assert.equal(admin.user.phone, `+92${adminInput(1).phone.slice(1)}`);

  // A UK mobile number is accepted and stored in E.164.
  const ukPhone = `+44 7400 12${run.slice(0, 4)}`;
  const uk = await call('POST', '/staff', {
    token: admin.accessToken,
    body: { fullName: 'UK Tech', phone: ukPhone, roles: ['TECHNICIAN'], password: 'Temp1234' },
  });
  assert.equal(uk.status, 201, JSON.stringify(uk.body));
  assert.equal(uk.body.phone, ukPhone.replace(/\s/g, ''));
  await call('PATCH', `/staff/${uk.body.memberId}`, { token: admin.accessToken, body: { isActive: false } });

  // Too few / too many digits, or a landline for a person, are refused.
  for (const bad of ['+92 300 12345', '+92 300 123456789', '+92 42 35761234']) {
    const res = await call('POST', '/staff', {
      token: admin.accessToken,
      body: { fullName: 'Bad Phone', phone: bad, roles: ['TECHNICIAN'], password: 'Temp1234' },
    });
    assert.equal(res.status, 400, bad);
    assert.ok(res.body.error.details.fields.phone);
  }
});

test('duplicate shop is refused with a message per field', async () => {
  const dup = shopInput(1, { name: `  test  REPAIR ${run}-1 `, city: 'TESTVILLE' });
  const res = await call('POST', '/shops/register', { body: { shop: dup, admin: adminInput(1) } });
  assert.equal(res.status, 409);
  const f = res.body.error.details.fields;
  for (const key of ['shop.phone', 'shop.email', 'shop.businessRegNo', 'shop.name', 'admin.phone', 'admin.email']) {
    assert.ok(f[key], `expected error for ${key}`);
  }
});

test('invalid registration lists field errors', async () => {
  const res = await call('POST', '/shops/register', {
    body: { shop: shopInput(9, { phone: '12', email: 'nope' }), admin: adminInput(9, { password: 'short' }) },
  });
  assert.equal(res.status, 400);
  const f = res.body.error.details.fields;
  assert.ok(f['shop.phone'] && f['shop.email'] && f['admin.password']);
});

test('staff: create, forced password change, role limits', async () => {
  const admin = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;

  const techPhone = phoneFor(7);
  createdUserPhones.push(techPhone);
  const created = await call('POST', '/staff', {
    token: admin.accessToken,
    body: { fullName: 'Tech One', phone: techPhone, roles: ['TECHNICIAN'], password: 'Temp1234' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.mustChangePassword, true);

  const tech = (await call('POST', '/auth/login', { body: { identifier: techPhone, password: 'Temp1234' } })).body;
  assert.equal(tech.user.mustChangePassword, true);

  const blocked = await call('GET', '/shops/me', { token: tech.accessToken });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');

  const changed = await call('POST', '/auth/change-password', {
    token: tech.accessToken,
    body: { currentPassword: 'Temp1234', newPassword: 'MyOwn1234' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.mustChangePassword, false);
  const techToken = changed.body.accessToken;

  assert.equal((await call('GET', '/shops/me', { token: techToken })).status, 200);
  assert.equal((await call('GET', '/staff', { token: techToken })).status, 403, 'technician cannot list staff');
  assert.equal((await call('PATCH', '/shops/me', { token: techToken, body: { city: 'X City' } })).status, 403);

  const list = await call('GET', '/staff?role=TECHNICIAN&status=active', { token: admin.accessToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 1);
});

test('staff safety rules: admin protected, deactivation signs out, work roles change', async () => {
  const admin = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;
  const staff = (await call('GET', '/staff', { token: admin.accessToken })).body;
  const me = staff.find((s) => s.isYou);
  const tech = staff.find((s) => s.fullName === 'Tech One');

  // The admin can also work as technician, and stop again.
  const selfTech = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { roles: ['TECHNICIAN'] } });
  assert.equal(selfTech.status, 200);
  assert.deepEqual(selfTech.body.roles, ['SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN']);
  const selfNoTech = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { roles: [] } });
  assert.deepEqual(selfNoTech.body.roles, ['SHOP_ADMIN', 'FRONT_DESK']);
  // Nobody else can be made admin through the staff API.
  const makeAdmin = await call('PATCH', `/staff/${tech.memberId}`, { token: admin.accessToken, body: { roles: ['SHOP_ADMIN'] } });
  assert.equal(makeAdmin.status, 400);
  // Staff need at least one work role.
  const none = await call('PATCH', `/staff/${tech.memberId}`, { token: admin.accessToken, body: { roles: [] } });
  assert.equal(none.status, 400);
  const selfOff = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { isActive: false } });
  assert.equal(selfOff.status, 400);

  const techSession = (await call('POST', '/auth/login', { body: { identifier: phoneFor(7), password: 'MyOwn1234' } })).body;
  const off = await call('PATCH', `/staff/${tech.memberId}`, { token: admin.accessToken, body: { isActive: false } });
  assert.equal(off.status, 200);
  assert.equal(off.body.isActive, false);

  // Old access token: still valid JWT, but membership check blocks shop routes at once.
  assert.equal((await call('GET', '/shops/me', { token: techSession.accessToken })).status, 403);
  // Refresh token for this shop was revoked.
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken: techSession.refreshToken } })).status, 401);

  // Reactivate as front desk AND technician (small shops).
  const on = await call('PATCH', `/staff/${tech.memberId}`, {
    token: admin.accessToken,
    body: { isActive: true, roles: ['FRONT_DESK', 'TECHNICIAN'] },
  });
  assert.equal(on.status, 200);
  assert.deepEqual(on.body.roles, ['FRONT_DESK', 'TECHNICIAN']);

  const both = (await call('POST', '/auth/login', { body: { identifier: phoneFor(7), password: 'MyOwn1234' } })).body;
  assert.equal((await call('GET', '/staff?role=TECHNICIAN', { token: both.accessToken })).status, 200, 'front desk part may list staff');
});

test('change shop admin: one admin per shop, password needed, old admin picks new role', async () => {
  const adminLogin = () => call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } });
  const admin = (await adminLogin()).body;
  const staff = (await call('GET', '/staff', { token: admin.accessToken })).body;
  const tech = staff.find((s) => s.fullName === 'Tech One');

  const wrongPw = await call('POST', '/shops/me/transfer-admin', {
    token: admin.accessToken,
    body: { newAdminMemberId: tech.memberId, password: 'nope', after: 'TECHNICIAN' },
  });
  assert.equal(wrongPw.status, 400);
  assert.ok(wrongPw.body.error.details.fields.password);

  const techSession = (await call('POST', '/auth/login', { body: { identifier: phoneFor(7), password: 'MyOwn1234' } })).body;
  const notAdmin = await call('POST', '/shops/me/transfer-admin', {
    token: techSession.accessToken,
    body: { newAdminMemberId: tech.memberId, password: 'MyOwn1234', after: 'TECHNICIAN' },
  });
  assert.equal(notAdmin.status, 403, 'only the admin can transfer');

  const done = await call('POST', '/shops/me/transfer-admin', {
    token: admin.accessToken,
    body: { newAdminMemberId: tech.memberId, password: 'Secret123', after: 'TECHNICIAN' },
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(done.body.activeShop.roles, ['TECHNICIAN'], 'old admin is now a technician');

  // Exactly one admin, and it is the new one.
  const list = (await call('GET', '/staff', { token: techSession.accessToken })).body;
  assert.deepEqual(list.filter((s) => s.isAdmin).map((s) => s.fullName), ['Tech One']);
  assert.equal((await call('GET', '/staff', { token: done.body.accessToken })).status, 403, 'old admin lost admin pages');

  // Give it back so later tests keep the original admin; this time test "leave" is refused for inactive targets.
  const oldAdmin = list.find((s) => s.fullName === 'Admin 1');
  const back = await call('POST', '/shops/me/transfer-admin', {
    token: techSession.accessToken,
    body: { newAdminMemberId: oldAdmin.memberId, password: 'MyOwn1234', after: 'BOTH' },
  });
  assert.equal(back.status, 200);
  assert.deepEqual(back.body.activeShop.roles, ['FRONT_DESK', 'TECHNICIAN']);
});

test('one shop cannot see or change another shop (NFR-13)', async () => {
  const shopB = await registerShop(2);
  const adminA = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;
  const staffA = (await call('GET', '/staff', { token: adminA.accessToken })).body;

  const listB = await call('GET', '/staff', { token: shopB.accessToken });
  assert.equal(listB.body.length, 1, 'shop B sees only its own staff');

  const res = await call('PATCH', `/staff/${staffA[0].memberId}`, { token: shopB.accessToken, body: { fullName: 'Hacked' } });
  assert.equal(res.status, 404);
});

test('change shop admin with "leave": old admin is removed from the shop', async () => {
  const s3 = await registerShop(3);
  const newPhone = phoneFor(8);
  createdUserPhones.push(newPhone);
  const added = await call('POST', '/staff', {
    token: s3.accessToken,
    body: { fullName: 'Next Owner', phone: newPhone, roles: ['FRONT_DESK'], password: 'Temp1234' },
  });
  // A new member must set their own password before they can become admin.
  const early = await call('POST', '/shops/me/transfer-admin', {
    token: s3.accessToken,
    body: { newAdminMemberId: added.body.memberId, password: 'Secret123', after: 'LEAVE' },
  });
  assert.equal(early.status, 400);

  const t = (await call('POST', '/auth/login', { body: { identifier: newPhone, password: 'Temp1234' } })).body;
  await call('POST', '/auth/change-password', { token: t.accessToken, body: { currentPassword: 'Temp1234', newPassword: 'Owner1234' } });

  const left = await call('POST', '/shops/me/transfer-admin', {
    token: s3.accessToken,
    body: { newAdminMemberId: added.body.memberId, password: 'Secret123', after: 'LEAVE' },
  });
  assert.equal(left.status, 200);
  assert.equal(left.body.activeShop, null, 'old admin no longer has this shop');

  const owner = (await call('POST', '/auth/login', { body: { identifier: newPhone, password: 'Owner1234' } })).body;
  assert.equal(owner.activeShop.isAdmin, true);
  assert.deepEqual(owner.activeShop.roles, ['SHOP_ADMIN', 'FRONT_DESK']);
});

test('shop profile update: saves, refuses duplicates, writes audit log', async () => {
  const admin = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;
  const ok = await call('PATCH', '/shops/me', { token: admin.accessToken, body: { address: '99 New Road' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.address, '99 New Road');

  const clash = await call('PATCH', '/shops/me', { token: admin.accessToken, body: { phone: shopInput(2).phone } });
  assert.equal(clash.status, 409);
  assert.ok(clash.body.error.details.fields.phone);

  const log = await prisma.auditLog.findFirst({ where: { shopId: admin.activeShop.shopId, action: 'SHOP_UPDATED' } });
  assert.equal(log.details.address.to, '99 New Road');
});

test('password reset: generic answer, one-time token, old sessions end', async () => {
  const unknown = await call('POST', '/auth/forgot-password', { body: { identifier: '03009999999' } });
  assert.equal(unknown.status, 200);
  const known = await call('POST', '/auth/forgot-password', { body: { identifier: adminInput(2).phone } });
  assert.equal(known.body.message, unknown.body.message, 'same answer whether or not the account exists');

  const session = (await call('POST', '/auth/login', { body: { identifier: adminInput(2).phone, password: 'Secret123' } })).body;
  const user = await prisma.user.findUnique({ where: { phone: `+92${adminInput(2).phone.slice(1)}` } });
  const token = `test-reset-token-${run}-abcdefghijklmnop`;
  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60000) },
  });

  const reset = await call('POST', '/auth/reset-password', { body: { token, newPassword: 'Fresh1234' } });
  assert.equal(reset.status, 200);
  const again = await call('POST', '/auth/reset-password', { body: { token, newPassword: 'Fresh1234' } });
  assert.equal(again.status, 400, 'token works only once');

  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).status, 401);
  const login = await call('POST', '/auth/login', { body: { identifier: adminInput(2).phone, password: 'Fresh1234' } });
  assert.equal(login.status, 200);
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
});
