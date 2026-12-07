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
const fs = require('fs');
const path = require('path');
const { sha256 } = require('../src/utils/ids');
const { UPLOAD_ROOT } = require('../src/modules/tickets/photos.service');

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
    where: { OR: [{ phone: { startsWith: `+92333${run}` } }, { phone: { startsWith: `+92334${run}` } }, { phone: { startsWith: '+44740012' } }, { email: { endsWith: `-${run}@test.local` } }] },
  });
  const userIds = users.map((u) => u.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ shopId: { in: shopIds } }, { actorId: { in: userIds } }] } });
  const inShops = { where: { shopId: { in: shopIds } } };
  await prisma.guestToken.deleteMany(inShops);
  await prisma.statusHistory.deleteMany(inShops);
  await prisma.ticketNote.deleteMany(inShops);
  await prisma.qualityCheck.deleteMany(inShops);
  await prisma.approvalMessage.deleteMany(inShops);
  await prisma.approvalRequest.deleteMany(inShops);
  await prisma.assignment.deleteMany(inShops);
  await prisma.ticketPhoto.deleteMany(inShops);
  await prisma.repairTicket.deleteMany(inShops);
  await prisma.customer.deleteMany(inShops);
  for (const id of shopIds) fs.rmSync(path.join(UPLOAD_ROOT, id), { recursive: true, force: true });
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
  assert.deepEqual(s.activeShop.roles, ['SHOP_ADMIN'], 'no work roles unless chosen');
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

  // The admin can also work as technician, front desk or both, and stop again.
  const selfTech = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { roles: ['TECHNICIAN'] } });
  assert.equal(selfTech.status, 200);
  assert.deepEqual(selfTech.body.roles, ['SHOP_ADMIN', 'TECHNICIAN']);
  const selfBoth = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { roles: ['FRONT_DESK', 'TECHNICIAN'] } });
  assert.deepEqual(selfBoth.body.roles, ['SHOP_ADMIN', 'FRONT_DESK', 'TECHNICIAN']);
  const selfNone = await call('PATCH', `/staff/${me.memberId}`, { token: admin.accessToken, body: { roles: [] } });
  assert.deepEqual(selfNone.body.roles, ['SHOP_ADMIN'], 'only the admin may have no work role');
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

// ---------------------------------------------------------------------------
// Milestone 3: customers and ticket intake
// ---------------------------------------------------------------------------

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

async function upload(pathName, token, files) {
  const form = new FormData();
  for (const f of files) form.append('photos', new Blob([f.data], { type: f.type || 'image/jpeg' }), f.name);
  const res = await fetch(`${base}${pathName}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const intake = (overrides = {}) => ({
  customer: { phone: phoneFor(9), fullName: 'Hassan Ali', email: '' },
  device: { category: 'PHONE', brand: 'Samsung', model: 'Galaxy A54', serialImei: '356938035643809' },
  reportedIssue: 'Screen cracked after a fall, touch not working',
  intakeCondition: 'Back glass scratched',
  accessories: 'Charger',
  priority: 'HIGH',
  ...overrides,
});

let shop4;
let deskToken;
let techToken;

test('M3 setup: a shop with a front desk and a technician', async () => {
  const admin4 = adminInput(4, { phone: `0334${run}4` });
  const reg = await call('POST', '/shops/register', { body: { shop: shopInput(4), admin: admin4 } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  shop4 = reg.body;
  for (const [n, roles] of [[5, ['FRONT_DESK']], [6, ['TECHNICIAN']]]) {
    const phone = `0334${run}${n}`;
    const res = await call('POST', '/staff', {
      token: shop4.accessToken,
      body: { fullName: `Staff ${n}`, phone, roles, password: 'Temp1234' },
    });
    assert.equal(res.status, 201);
    const first = (await call('POST', '/auth/login', { body: { identifier: phone, password: 'Temp1234' } })).body;
    const changed = await call('POST', '/auth/change-password', {
      token: first.accessToken,
      body: { currentPassword: 'Temp1234', newPassword: 'Staff1234' },
    });
    if (n === 5) deskToken = changed.body.accessToken;
    else techToken = changed.body.accessToken;
  }
});

test('ticket intake: customer, ticket, first status and tracking link in one step', async () => {
  const res = await call('POST', '/tickets', { token: deskToken, body: intake() });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const { ticket, tracking } = res.body;
  assert.match(ticket.publicRef, /^RT-[0-9A-Z]{8}$/);
  assert.equal(ticket.status, 'RECEIVED');
  assert.equal(ticket.version, 1);
  assert.equal(ticket.customer.phone, `+92${phoneFor(9).slice(1)}`);
  assert.equal(ticket.statusHistory.length, 1);
  assert.equal(ticket.statusHistory[0].toStatus, 'RECEIVED');
  assert.equal(ticket.trackingLink.active, true);
  assert.match(tracking.url, /\/track\/[A-Za-z0-9_-]{40,}$/);
  assert.match(tracking.qrDataUrl, /^data:image\/png;base64,/);

  // Only the hash of the tracking token is stored (FR-19).
  const token = tracking.url.split('/track/')[1];
  const stored = await prisma.guestToken.findFirst({ where: { ticketId: ticket.id } });
  assert.equal(stored.tokenHash, sha256(token));
});

test('same phone books a second device for the same customer (FR-16)', async () => {
  const lookup = await call('GET', `/customers/lookup?phone=${encodeURIComponent(phoneFor(9))}`, { token: deskToken });
  assert.equal(lookup.status, 200);
  assert.equal(lookup.body.customer.fullName, 'Hassan Ali');
  assert.equal(lookup.body.recentTickets.length, 1);

  const second = await call('POST', '/tickets', {
    token: deskToken,
    body: intake({ device: { category: 'LAPTOP', brand: 'Dell', model: 'Latitude 5420' }, reportedIssue: 'Does not power on' }),
  });
  assert.equal(second.status, 201);
  assert.equal(second.body.ticket.customer.id, lookup.body.customer.id);

  const unknown = await call('GET', '/customers/lookup?phone=03009998887', { token: deskToken });
  assert.equal(unknown.body.customer, null);
});

test('ticket search by reference, phone, brand and status', async () => {
  const all = (await call('GET', '/tickets', { token: deskToken })).body;
  assert.equal(all.total, 2);
  const ref = all.items.find((t) => t.brand === 'Samsung').publicRef;

  const byRef = (await call('GET', `/tickets?q=${ref.toLowerCase()}`, { token: deskToken })).body;
  assert.deepEqual(byRef.items.map((t) => t.publicRef), [ref]);
  const byPhone = (await call('GET', `/tickets?q=${phoneFor(9).slice(0, 8)}`, { token: deskToken })).body;
  assert.equal(byPhone.total, 2, 'local 03... digits match the stored +92 number');
  const byBrand = (await call('GET', '/tickets?q=dell', { token: deskToken })).body;
  assert.equal(byBrand.total, 1);
  assert.equal((await call('GET', '/tickets?status=CLOSED', { token: deskToken })).body.total, 0);
  assert.equal((await call('GET', '/tickets?status=OPEN', { token: deskToken })).body.total, 2);
});

test('technicians see only tickets assigned to them and cannot book tickets', async () => {
  const list = await call('GET', '/tickets', { token: techToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 0);
  const anyId = (await call('GET', '/tickets', { token: deskToken })).body.items[0].id;
  assert.equal((await call('GET', `/tickets/${anyId}`, { token: techToken })).status, 404);
  assert.equal((await call('POST', '/tickets', { token: techToken, body: intake() })).status, 403);
  assert.equal((await call('GET', '/customers?q=Hassan', { token: techToken })).status, 403);
});

test('editing uses the version number so two people cannot overwrite each other (FR-14, FR-60)', async () => {
  const t = (await call('GET', '/tickets?q=samsung', { token: deskToken })).body.items[0];
  const edit = await call('PATCH', `/tickets/${t.id}`, { token: deskToken, body: { version: 1, priority: 'URGENT', accessories: '' } });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal(edit.body.version, 2);
  assert.equal(edit.body.priority, 'URGENT');
  assert.equal(edit.body.accessories, null, 'empty string clears the field');

  const stale = await call('PATCH', `/tickets/${t.id}`, { token: deskToken, body: { version: 1, priority: 'LOW' } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'VERSION_CONFLICT');

  const log = await prisma.auditLog.findFirst({ where: { entityId: t.id, action: 'TICKET_UPDATED' } });
  assert.deepEqual(log.details.priority, { from: 'HIGH', to: 'URGENT' });
});

test('cancel needs a reason, records history, and closes the ticket for editing', async () => {
  const t = (await call('GET', '/tickets?q=dell', { token: deskToken })).body.items[0];
  const noReason = await call('POST', `/tickets/${t.id}/cancel`, { token: deskToken, body: { version: 1, reason: '' } });
  assert.equal(noReason.status, 400);

  const done = await call('POST', `/tickets/${t.id}/cancel`, {
    token: deskToken,
    body: { version: 1, reason: 'Customer decided not to repair' },
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'CANCELLED');
  assert.equal(done.body.isClosed, true);
  assert.deepEqual(done.body.statusHistory.map((h) => h.toStatus), ['RECEIVED', 'CANCELLED']);

  assert.equal((await call('PATCH', `/tickets/${t.id}`, { token: deskToken, body: { version: 2, priority: 'LOW' } })).status, 400);
  assert.equal((await call('POST', `/tickets/${t.id}/cancel`, { token: deskToken, body: { version: 2, reason: 'Again' } })).status, 400);
});

test('intake photos: real images only, size limit, private to the shop (FR-11)', async () => {
  const t = (await call('GET', '/tickets?q=samsung', { token: deskToken })).body.items[0];
  const ok = await upload(`/tickets/${t.id}/photos`, deskToken, [{ name: 'front.jpg', data: JPEG }]);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));

  const fake = await upload(`/tickets/${t.id}/photos`, deskToken, [{ name: 'virus.jpg', data: Buffer.from('not an image') }]);
  assert.equal(fake.status, 400, 'checked by content, not by name');
  const big = await upload(`/tickets/${t.id}/photos`, deskToken, [{ name: 'big.jpg', data: Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]) }]);
  assert.equal(big.status, 400);

  const detail = (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body;
  assert.equal(detail.photos.length, 1);
  const photoUrl = `${base}/tickets/${t.id}/photos/${detail.photos[0].id}`;
  const own = await fetch(photoUrl, { headers: { authorization: `Bearer ${deskToken}` } });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(photoUrl)).status, 401, 'no token, no photo');

  const otherShop = (await call('POST', '/auth/login', { body: { identifier: adminInput(1).phone, password: 'Secret123' } })).body;
  assert.equal((await fetch(photoUrl, { headers: { authorization: `Bearer ${otherShop.accessToken}` } })).status, 404);
  assert.equal((await call('GET', `/tickets/${t.id}`, { token: otherShop.accessToken })).status, 404, 'NFR-13');
});

test('a new tracking link replaces the old one (FR-21)', async () => {
  const t = (await call('GET', '/tickets?q=samsung', { token: deskToken })).body.items[0];
  const a = await call('POST', `/tickets/${t.id}/tracking-link`, { token: deskToken });
  const b = await call('POST', `/tickets/${t.id}/tracking-link`, { token: deskToken });
  assert.equal(b.status, 200);
  assert.notEqual(a.body.url, b.body.url);
  const active = await prisma.guestToken.count({ where: { ticketId: t.id, revokedAt: null } });
  assert.equal(active, 1);

  // The current QR can be shown again (reprinting the receipt) and it is the newest one.
  const again = await call('GET', `/tickets/${t.id}/tracking-link`, { token: deskToken });
  assert.equal(again.status, 200);
  assert.equal(again.body.tracking.url, b.body.url);
  assert.match(again.body.tracking.qrDataUrl, /^data:image\/png;base64,/);

  const stats = (await call('GET', '/tickets/stats', { token: deskToken })).body;
  assert.equal(stats.total, 2);
  assert.equal(stats.open, 1);
  assert.equal(stats.byStatus.CANCELLED, 1);
});

// ---------------------------------------------------------------------------
// Milestone 4: assignment, repair workflow, notes, device return, guest tracking
// ---------------------------------------------------------------------------

let bothToken; // staff 7 works as front desk and technician
let techId;
let bothId;

const ticketFor = async (name, digit) => {
  const res = await call('POST', '/tickets', {
    token: deskToken,
    body: intake({ customer: { phone: phoneFor(digit), fullName: name, email: '' } }),
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.ticket;
};
// Front desk assigns; the technician accepts (asked only when the shop has other technicians).
const assignAccepted = async (t, technicianId, token) => {
  let res = (await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId, version: t.version } })).body;
  if (res.assignmentStatus === 'PENDING') {
    res = (await call('POST', `/tickets/${t.id}/assignment/respond`, { token, body: { accept: true, version: res.version } })).body;
  }
  return res;
};
const trackToken = async (t) =>
  (await call('GET', `/tickets/${t.id}/tracking-link`, { token: deskToken })).body.tracking.url.split('/track/')[1];
const move = (t, to, token, message, testReport) =>
  call('POST', `/tickets/${t.id}/status`, {
    token,
    body: { to, version: t.version, ...(message ? { message } : {}), ...(testReport ? { testReport } : {}) },
  });

test('M4 setup: technician list shows who can repair and their open work', async () => {
  const phone = `0334${run}7`;
  const res = await call('POST', '/staff', {
    token: shop4.accessToken,
    body: { fullName: 'Staff 7', phone, roles: ['FRONT_DESK', 'TECHNICIAN'], password: 'Temp1234' },
  });
  assert.equal(res.status, 201);
  const first = (await call('POST', '/auth/login', { body: { identifier: phone, password: 'Temp1234' } })).body;
  bothToken = (await call('POST', '/auth/change-password', { token: first.accessToken, body: { currentPassword: 'Temp1234', newPassword: 'Staff1234' } })).body.accessToken;

  const list = await call('GET', '/tickets/technicians', { token: deskToken });
  assert.equal(list.status, 200);
  const names = list.body.items.map((i) => i.fullName).sort();
  assert.deepEqual(names, ['Staff 6', 'Staff 7'], 'only staff with the Technician role');
  techId = list.body.items.find((i) => i.fullName === 'Staff 6').id;
  bothId = list.body.items.find((i) => i.fullName === 'Staff 7').id;
  assert.equal((await call('GET', '/tickets/technicians', { token: techToken })).status, 403);
});

test('repair workflow: allowed steps only, by the right person, each one in the history (FR-25 to FR-28)', async () => {
  let t = await ticketFor('Ayesha Malik', 8);

  // No technician yet: repair work cannot start.
  assert.equal((await move(t, 'DIAGNOSING', shop4.accessToken)).status, 403);

  const assigned = await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId: techId, version: t.version } });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  t = assigned.body;
  assert.equal(t.assignedTechnician.id, techId);
  assert.equal(t.assignments.length, 1);
  assert.equal(t.assignmentStatus, 'PENDING', 'other technicians exist, so he may accept or decline');

  // The technician sees it, but must accept the job before working on it.
  let techView = (await call('GET', `/tickets/${t.id}`, { token: techToken })).body;
  assert.equal(techView.actions.canRespondToAssignment, true);
  assert.deepEqual(techView.actions.transitions, []);
  assert.equal((await move(t, 'DIAGNOSING', techToken)).status, 403);
  t = (await call('POST', `/tickets/${t.id}/assignment/respond`, { token: techToken, body: { accept: true, version: t.version } })).body;
  assert.equal(t.assignmentStatus, 'ACCEPTED');
  techView = (await call('GET', `/tickets/${t.id}`, { token: techToken })).body;
  assert.deepEqual(techView.actions.transitions.map((x) => x.to), ['DIAGNOSING']);
  assert.equal(techView.actions.canAssign, false);
  const deskView = (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body;
  assert.deepEqual(deskView.actions.transitions, [], 'front desk does not do repair work');
  assert.equal((await move(t, 'DIAGNOSING', deskToken)).status, 403);

  t = (await move(t, 'DIAGNOSING', techToken)).body;
  assert.equal(t.status, 'DIAGNOSING');

  const jump = await move(t, 'READY_FOR_PICKUP', techToken);
  assert.equal(jump.status, 400, 'cannot skip the repair');
  const stale = await call('POST', `/tickets/${t.id}/status`, { token: techToken, body: { to: 'REPAIRING', version: t.version - 1 } });
  assert.equal(stale.status, 409);

  assert.equal((await move(t, 'AWAITING_APPROVAL', techToken, 'Needs approval')).status, 400, 'must say what needs approval');
  t = (
    await call('POST', `/tickets/${t.id}/status`, {
      token: techToken,
      body: { to: 'AWAITING_APPROVAL', version: t.version, message: 'Screen replacement needed: Rs 8,500', approval: { title: 'Replace screen', estimatedCost: 8500 } },
    })
  ).body;
  assert.equal(t.approval.status, 'PENDING');
  // Only the customer can approve, on the tracking page: staff have no step from here.
  assert.deepEqual(t.actions.transitions, []);
  assert.equal((await move(t, 'REPAIRING', deskToken, 'Customer said yes')).status, 400);
  assert.equal((await move(t, 'REPAIRING', techToken)).status, 400);
  assert.equal((await call('POST', `/track/${await trackToken(t)}/approval/approve`)).status, 200);
  t = (await call('GET', `/tickets/${t.id}`, { token: techToken })).body;
  assert.equal(t.status, 'REPAIRING');
  assert.equal(t.approval.status, 'APPROVED');
  assert.equal(t.approval.decidedBy, 'CUSTOMER');
  t = (await move(t, 'QUALITY_CHECK', techToken)).body;
  t = (await move(t, 'READY_FOR_PICKUP', techToken, 'Ready, please bring your receipt', 'Screen, touch, charging and calls tested: all fine.')).body;
  assert.equal(t.status, 'READY_FOR_PICKUP', 'passed test report');

  // Handing over is counter work, and records the device return (FR-89).
  assert.equal((await move(t, 'COMPLETED', techToken)).status, 403);
  t = (await move(t, 'COMPLETED', deskToken)).body;
  assert.equal(t.status, 'COMPLETED');
  assert.equal(t.isClosed, true);
  assert.ok(t.deviceReturnedAt);
  assert.deepEqual(
    t.statusHistory.map((h) => h.toStatus),
    ['RECEIVED', 'DIAGNOSING', 'AWAITING_APPROVAL', 'REPAIRING', 'QUALITY_CHECK', 'READY_FOR_PICKUP', 'COMPLETED'],
  );
  assert.equal(t.statusHistory[2].reason, 'Screen replacement needed: Rs 8,500');
  assert.deepEqual(t.actions.transitions, []);
  const audits = await prisma.auditLog.count({ where: { entityId: t.id, action: 'TICKET_STATUS_CHANGED' } });
  assert.equal(audits, 5, 'the approval itself was the customer\'s');
});

test('reassignment keeps the history; work cannot be left without a technician (FR-30)', async () => {
  let t = await ticketFor('Bilal Ahmed', 7);
  t = await assignAccepted(t, techId, techToken);
  assert.equal((await call('POST', `/tickets/${t.id}/assign`, { token: techToken, body: { technicianId: bothId, version: t.version } })).status, 403);

  t = (await move(t, 'DIAGNOSING', techToken)).body;
  const remove = await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId: null, version: t.version } });
  assert.equal(remove.status, 400, 'work started: reassign instead of removing');
  const wrong = await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId: shop4.user.id, version: t.version } });
  assert.equal(wrong.status, 400, 'the admin is not a technician in this shop');

  t = await assignAccepted(t, bothId, bothToken);
  assert.equal(t.assignedTechnician.id, bothId);
  assert.equal(t.assignments.length, 2);
  assert.ok(t.assignments[0].unassignedAt, 'first assignment closed');
  assert.equal(t.assignments[1].unassignedAt, null);
  assert.equal((await call('GET', `/tickets/${t.id}`, { token: techToken })).status, 404, 'old technician no longer sees it');

  const mine = await call('GET', '/tickets?technician=me', { token: bothToken });
  assert.deepEqual(mine.body.items.map((i) => i.id), [t.id]);
});

test('unrepairable needs the technician or admin and a reason; then the device is returned (FR-88, FR-89)', async () => {
  let t = (await call('GET', '/tickets?technician=me', { token: bothToken })).body.items[0];
  t = (await call('GET', `/tickets/${t.id}`, { token: bothToken })).body;
  assert.equal(t.status, 'DIAGNOSING');

  assert.equal((await move(t, 'UNREPAIRABLE', deskToken, 'No parts')).status, 403, 'front desk only');
  const noReason = await move(t, 'UNREPAIRABLE', bothToken);
  assert.equal(noReason.status, 400);
  t = (await move(t, 'UNREPAIRABLE', bothToken, 'The motherboard is damaged by water; no replacement part exists')).body;
  assert.equal(t.status, 'UNREPAIRABLE');
  assert.equal(t.deviceReturnedAt, null);
  assert.equal(t.actions.canRecordReturn, true);

  assert.equal((await call('POST', `/tickets/${t.id}/return`, { token: techToken, body: { version: t.version } })).status, 403);
  const back = await call('POST', `/tickets/${t.id}/return`, { token: deskToken, body: { version: t.version } });
  assert.equal(back.status, 200);
  assert.ok(back.body.deviceReturnedAt);
  assert.equal(back.body.deviceReturnedBy.fullName, 'Staff 5');
  const again = await call('POST', `/tickets/${t.id}/return`, { token: deskToken, body: { version: back.body.version } });
  assert.equal(again.status, 400);
});

test('notes: diagnosis and repair notes by the technician, internal notes by anyone (FR-31 to FR-33)', async () => {
  let t = await ticketFor('Zara Khan', 6);
  t = await assignAccepted(t, techId, techToken);

  const diag = await call('POST', `/tickets/${t.id}/notes`, {
    token: techToken,
    body: { kind: 'DIAGNOSIS', body: 'Display connector loose, LCD fine', timeSpentMinutes: 30, partsRequired: 'Display flex cable' },
  });
  assert.equal(diag.status, 201, JSON.stringify(diag.body));
  assert.equal((await call('POST', `/tickets/${t.id}/notes`, { token: deskToken, body: { kind: 'DIAGNOSIS', body: 'Looks like the screen' } })).status, 403);
  assert.equal((await call('POST', `/tickets/${t.id}/notes`, { token: deskToken, body: { kind: 'INTERNAL', body: 'Customer prefers a call after 5 pm' } })).status, 201);
  assert.equal((await call('POST', `/tickets/${t.id}/notes`, { token: techToken, body: { kind: 'REPAIR', body: 'Done', timeSpentMinutes: -5 } })).status, 400);

  const detail = (await call('GET', `/tickets/${t.id}`, { token: techToken })).body;
  assert.equal(detail.notes.length, 2);
  assert.equal(detail.notes[0].kind, 'INTERNAL', 'newest first');
  assert.equal(detail.notes[1].timeSpentMinutes, 30);
  assert.equal(detail.notes[1].partsRequired, 'Display flex cable');
});

test('guest tracking page: public, shows progress, hides staff-only data (FR-18 to FR-24, FR-29)', async () => {
  const done = (await call('GET', '/tickets?q=Ayesha', { token: deskToken })).body.items[0];
  const link = (await call('GET', `/tickets/${done.id}/tracking-link`, { token: deskToken })).body.tracking;
  const token = link.url.split('/track/')[1];

  const res = await call('GET', `/track/${token}`); // no sign-in
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.ticket.publicRef, done.publicRef);
  assert.equal(res.body.ticket.status, 'COMPLETED');
  assert.equal(res.body.shop.name, shopInput(4).name);
  assert.deepEqual(
    res.body.timeline.map((e) => e.status),
    ['RECEIVED', 'DIAGNOSING', 'AWAITING_APPROVAL', 'REPAIRING', 'QUALITY_CHECK', 'READY_FOR_PICKUP', 'COMPLETED'],
  );
  assert.equal(res.body.timeline[2].message, 'Screen replacement needed: Rs 8,500');

  // Nothing staff-only or identifying leaks (FR-24).
  const text = JSON.stringify(res.body);
  const customerPhone = `+92${phoneFor(8).slice(1)}`;
  for (const secret of ['356938035643809', 'Staff 5', 'Staff 6', customerPhone, 'Ayesha', 'Back glass scratched', 'actor']) {
    assert.ok(!text.includes(secret), `tracking page must not contain ${secret}`);
  }

  const bad = await call('GET', '/track/not-a-real-token-1234567890');
  assert.equal(bad.status, 404);
  assert.equal(bad.body.error.code, 'TRACKING_LINK_INVALID');

  // A replaced link stops working; an expired one too (FR-21).
  await call('POST', `/tickets/${done.id}/tracking-link`, { token: deskToken });
  assert.equal((await call('GET', `/track/${token}`)).status, 404);
  const fresh = (await call('GET', `/tickets/${done.id}/tracking-link`, { token: deskToken })).body.tracking.url.split('/track/')[1];
  assert.equal((await call('GET', `/track/${fresh}`)).status, 200);
  await prisma.guestToken.updateMany({ where: { ticketId: done.id, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call('GET', `/track/${fresh}`)).status, 404);
});

test('leaving quality check needs the technician\'s test report; testing can send the device back (FR-48)', async () => {
  let t = await ticketFor('Omar Farooq', 5);
  t = await assignAccepted(t, techId, techToken);
  for (const to of ['DIAGNOSING', 'REPAIRING', 'QUALITY_CHECK']) t = (await move(t, to, techToken)).body;

  // In quality check: all four ways out are offered, each asking for the report.
  assert.deepEqual(t.actions.transitions.map((x) => x.to), ['READY_FOR_PICKUP', 'REPAIRING', 'DIAGNOSING', 'UNREPAIRABLE']);
  assert.ok(t.actions.transitions.every((x) => x.testReportRequired));
  assert.equal((await move(t, 'READY_FOR_PICKUP', techToken)).status, 400, 'no report');

  // Test fails: back to diagnosis, with the report saved.
  t = (await move(t, 'DIAGNOSING', techToken, 'We found another fault and are checking it.', 'Charges only to 40%, then stops.')).body;
  assert.equal(t.status, 'DIAGNOSING');
  assert.equal(t.qualityChecks.length, 1);
  assert.equal(t.qualityChecks[0].result, 'FAILED');
  assert.equal(t.qualityChecks[0].report, 'Charges only to 40%, then stops.');
  assert.equal(t.qualityChecks[0].nextStatus, 'DIAGNOSING');
  assert.equal(t.qualityChecks[0].testedBy.fullName, 'Staff 6');

  // Second round passes.
  for (const to of ['REPAIRING', 'QUALITY_CHECK']) t = (await move(t, to, techToken)).body;
  t = (await move(t, 'READY_FOR_PICKUP', techToken, null, 'Charged 0 to 100% twice, holds charge overnight.')).body;
  assert.equal(t.status, 'READY_FOR_PICKUP');
  assert.equal(t.qualityChecks.length, 2);
  assert.equal(t.qualityChecks[0].result, 'PASSED', 'newest first');

  // Test reports are staff-only: not on the tracking page.
  const token = (await call('GET', `/tickets/${t.id}/tracking-link`, { token: deskToken })).body.tracking.url.split('/track/')[1];
  const page = JSON.stringify((await call('GET', `/track/${token}`)).body);
  assert.ok(!page.includes('Charges only to 40%'));
});

test('shop admin without work roles: sees tickets read-only and can only close one, as Cancelled with a reason', async () => {
  const admin = shop4.accessToken; // registered without front desk or technician
  let t = await ticketFor('Sana Iqbal', 4);
  t = await assignAccepted(t, techId, techToken);
  t = (await move(t, 'DIAGNOSING', techToken)).body;

  assert.equal((await call('GET', '/tickets', { token: admin })).status, 200);
  assert.equal((await call('GET', '/tickets/stats', { token: admin })).status, 200);
  const view = await call('GET', `/tickets/${t.id}`, { token: admin });
  assert.equal(view.status, 200);
  assert.deepEqual(view.body.actions.transitions, []);
  for (const key of ['canEdit', 'canCancel', 'canAssign', 'canRecordReturn', 'canAddNotes', 'canWriteWorkNotes', 'canManagePhotos']) {
    assert.equal(view.body.actions[key], false, key);
  }
  assert.equal(view.body.actions.canAdminClose, true);

  // No ticket work.
  assert.equal((await call('POST', '/tickets', { token: admin, body: intake() })).status, 403);
  assert.equal((await call('GET', `/customers/lookup?phone=${phoneFor(4)}`, { token: admin })).status, 403);
  assert.equal((await call('PATCH', `/tickets/${t.id}`, { token: admin, body: { version: t.version, priority: 'LOW' } })).status, 403);
  assert.equal((await call('POST', `/tickets/${t.id}/assign`, { token: admin, body: { technicianId: bothId, version: t.version } })).status, 403);
  assert.equal((await move(t, 'REPAIRING', admin)).status, 403);
  assert.equal((await call('POST', `/tickets/${t.id}/notes`, { token: admin, body: { kind: 'INTERNAL', body: 'Hello there' } })).status, 403);

  // The one thing the admin can do: close it, with a reason. Front desk cannot use this.
  assert.equal((await call('POST', `/tickets/${t.id}/admin-close`, { token: deskToken, body: { reason: 'Customer complaint', version: t.version } })).status, 403);
  assert.equal((await call('POST', `/tickets/${t.id}/admin-close`, { token: admin, body: { reason: 'no', version: t.version } })).status, 400);
  const closed = await call('POST', `/tickets/${t.id}/admin-close`, {
    token: admin,
    body: { reason: 'Closed by the shop after a complaint; please collect your device.', version: t.version },
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'CANCELLED');
  assert.equal(closed.body.statusHistory.at(-1).fromStatus, 'DIAGNOSING');
  assert.equal((await prisma.auditLog.count({ where: { entityId: t.id, action: 'TICKET_CLOSED_BY_ADMIN' } })), 1);
  assert.equal((await call('POST', `/tickets/${t.id}/admin-close`, { token: admin, body: { reason: 'Again please', version: closed.body.version } })).status, 400);

  // Front desk hands the device back as for any cancelled ticket.
  const desk = (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body;
  assert.equal(desk.actions.canRecordReturn, true);

  // An admin who also works front desk can do counter work.
  const me = (await call('GET', '/staff', { token: admin })).body.find((m) => m.isYou);
  await call('PATCH', `/staff/${me.memberId}`, { token: admin, body: { roles: ['FRONT_DESK'] } });
  const relogin = (await call('POST', '/auth/login', { body: { identifier: `0334${run}4`, password: adminInput(4).password } })).body;
  assert.deepEqual(relogin.activeShop.roles, ['SHOP_ADMIN', 'FRONT_DESK']);
  assert.equal((await call('GET', `/customers/lookup?phone=${phoneFor(4)}`, { token: relogin.accessToken })).status, 200);
});

test('customer approval from the tracking page: approve, decline, or message the shop (FR-26, FR-29)', async () => {
  const toApproval = async (name, digit, approval) => {
    let t = await ticketFor(name, digit);
    t = await assignAccepted(t, techId, techToken);
    t = (await move(t, 'DIAGNOSING', techToken)).body;
    t = (await call('POST', `/tickets/${t.id}/status`, { token: techToken, body: { to: 'AWAITING_APPROVAL', version: t.version, approval } })).body;
    const url = (await call('GET', `/tickets/${t.id}/tracking-link`, { token: deskToken })).body.tracking.url;
    return { t, token: url.split('/track/')[1] };
  };

  // 1. The customer asks a question, the shop answers, then the customer approves.
  const a = await toApproval('Hina Riaz', 3, { title: 'Replace battery', details: 'Original quality, 3 months warranty', estimatedCost: 6500 });
  assert.equal(a.t.status, 'AWAITING_APPROVAL');
  assert.equal(a.t.statusHistory.at(-1).reason, 'Your approval is needed: Replace battery: Rs 6,500');

  let page = (await call('GET', `/track/${a.token}`)).body;
  assert.equal(page.approval.title, 'Replace battery');
  assert.equal(page.approval.estimatedCost, 6500);
  assert.equal(page.approval.status, 'PENDING');
  assert.ok(!JSON.stringify(page).includes('Staff 6'), 'no staff names');

  const ask = await call('POST', `/track/${a.token}/approval/messages`, { body: { body: 'Is the battery original?' } });
  assert.equal(ask.status, 201);
  assert.deepEqual(ask.body.approval.messages.map((m) => m.from), ['YOU']);
  let list = (await call('GET', '/tickets?q=Hina', { token: deskToken })).body.items;
  assert.equal(list[0].customerWaiting, true, 'list shows the customer is waiting');

  assert.equal((await call('POST', `/tickets/${a.t.id}/approval/messages`, { token: deskToken, body: { body: 'Yes, original, 3 months warranty.' } })).status, 201);
  list = (await call('GET', '/tickets?q=Hina', { token: deskToken })).body.items;
  assert.equal(list[0].customerWaiting, false);

  const ok = await call('POST', `/track/${a.token}/approval/approve`);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.ticket.status, 'REPAIRING');
  assert.equal(ok.body.approval.status, 'APPROVED');
  assert.equal(ok.body.approval.decidedBy, 'CUSTOMER');
  assert.equal((await call('POST', `/track/${a.token}/approval/approve`)).status, 400, 'only once');
  assert.equal((await call('POST', `/track/${a.token}/approval/messages`, { body: { body: 'Thanks' } })).status, 400, 'conversation closed');
  const staffView = (await call('GET', `/tickets/${a.t.id}`, { token: deskToken })).body;
  assert.equal(staffView.statusHistory.at(-1).actor, null, 'changed by the customer, not staff');
  assert.equal(staffView.approval.messages.length, 2);
  assert.equal(staffView.approval.messages[1].staff.fullName, 'Staff 5');

  // 2. The customer declines: cancelled, device ready to collect.
  const d = await toApproval('Usman Ali', 2, { title: 'Replace motherboard', estimatedCost: 22000 });
  const no = await call('POST', `/track/${d.token}/approval/decline`, { body: { reason: 'Too expensive' } });
  assert.equal(no.status, 200, JSON.stringify(no.body));
  assert.equal(no.body.ticket.status, 'CANCELLED');
  assert.equal(no.body.ticket.deviceReturnedAt, null);
  assert.equal(no.body.timeline.at(-1).message, 'You declined the repair. Your device is ready to collect.');
  const after = (await call('GET', `/tickets/${d.t.id}`, { token: deskToken })).body;
  assert.equal(after.cancelReason, 'Declined by the customer: Too expensive');
  assert.equal(after.approval.status, 'DECLINED');
  assert.equal(after.actions.canRecordReturn, true, 'front desk hands the device back');

  // 3. Nothing to answer on a ticket that is not waiting for approval; bad links refused.
  assert.equal((await call('POST', `/track/${d.token}/approval/approve`)).status, 400);
  assert.equal((await call('POST', '/track/not-a-real-token-1234567890/approval/approve')).status, 404);
});

test('technician accepts or declines a job; a shop\'s only technician is not asked', async () => {
  let t = await ticketFor('Rabia Saleem', 1);
  t = (await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId: techId, version: t.version } })).body;
  assert.equal(t.assignmentStatus, 'PENDING');

  assert.equal((await call('POST', `/tickets/${t.id}/assignment/respond`, { token: bothToken, body: { accept: false, reason: 'Busy', version: t.version } })).status, 403, 'not his job');
  assert.equal((await call('POST', `/tickets/${t.id}/assignment/respond`, { token: techToken, body: { accept: false, version: t.version } })).status, 400, 'reason needed');
  const no = await call('POST', `/tickets/${t.id}/assignment/respond`, { token: techToken, body: { accept: false, reason: 'No tools for this laptop model', version: t.version } });
  assert.equal(no.status, 200, JSON.stringify(no.body));
  assert.equal((await call('GET', `/tickets/${t.id}`, { token: techToken })).status, 404, 'no longer his');

  t = (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body;
  assert.equal(t.assignedTechnician, null);
  assert.equal(t.lastDecline.technician.fullName, 'Staff 6');
  assert.equal(t.lastDecline.reason, 'No tools for this laptop model');
  assert.equal((await call('GET', '/tickets?technician=none&q=Rabia', { token: deskToken })).body.items.length, 1, 'back in "not assigned"');

  // Reassigned to another technician, who accepts.
  t = (await call('POST', `/tickets/${t.id}/assign`, { token: deskToken, body: { technicianId: bothId, version: t.version } })).body;
  const yes = (await call('POST', `/tickets/${t.id}/assignment/respond`, { token: bothToken, body: { accept: true, version: t.version } })).body;
  assert.equal(yes.assignmentStatus, 'ACCEPTED');
  assert.equal((await call('POST', `/tickets/${t.id}/assignment/respond`, { token: bothToken, body: { accept: false, reason: 'Changed my mind', version: yes.version } })).status, 400, 'answer once');

  // A shop with one technician: no choice, accepted at once.
  const soloAdmin = adminInput(5, { phone: `0334${run}8` });
  const reg = await call('POST', '/shops/register', { body: { shop: shopInput(5), admin: soloAdmin, alsoFrontDesk: true, alsoTechnician: true } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const login = reg.body;
  const st = (await call('POST', '/tickets', { token: login.accessToken, body: intake({ customer: { phone: phoneFor(9), fullName: 'Solo Customer', email: '' } }) })).body.ticket;
  const soloAssigned = (await call('POST', `/tickets/${st.id}/assign`, { token: login.accessToken, body: { technicianId: login.user.id, version: st.version } })).body;
  assert.equal(soloAssigned.assignmentStatus, 'ACCEPTED');
  assert.equal(soloAssigned.actions.canRespondToAssignment, false);
});

test('waiting for parts: the technician lists the parts; the customer confirms providing them and it goes back to diagnosis', async () => {
  let t = await ticketFor('Faisal Javed', 0);
  t = await assignAccepted(t, techId, techToken);
  t = (await move(t, 'DIAGNOSING', techToken)).body;

  assert.equal((await move(t, 'AWAITING_PARTS', techToken)).status, 400, 'parts must be written');
  t = (
    await call('POST', `/tickets/${t.id}/status`, {
      token: techToken,
      body: { to: 'AWAITING_PARTS', version: t.version, parts: { list: 'Galaxy A54 charging port', details: 'Original part from a Samsung dealer' } },
    })
  ).body;
  assert.equal(t.status, 'AWAITING_PARTS');
  assert.equal(t.approval.kind, 'PARTS');
  assert.equal(t.statusHistory.at(-1).reason, 'Parts needed: Galaxy A54 charging port. Please bring them to the shop.');
  assert.deepEqual(t.actions.transitions.map((x) => x.to), ['UNREPAIRABLE'], 'only the customer moves it on');

  const token = await trackToken(t);
  let page = (await call('GET', `/track/${token}`)).body;
  assert.equal(page.approval.kind, 'PARTS');
  assert.equal(page.approval.title, 'Galaxy A54 charging port');
  assert.equal((await call('POST', `/track/${token}/approval/approve`)).status, 400, 'not an approval');

  page = (await call('POST', `/track/${token}/parts/provided`)).body;
  assert.equal(page.ticket.status, 'DIAGNOSING');
  assert.equal(page.approval.status, 'PROVIDED');
  assert.equal((await call('POST', `/track/${token}/parts/provided`)).status, 400, 'only once');

  // Same process again from diagnosis.
  t = (await call('GET', `/tickets/${t.id}`, { token: techToken })).body;
  assert.deepEqual(t.actions.transitions.map((x) => x.to), ['AWAITING_APPROVAL', 'AWAITING_PARTS', 'REPAIRING', 'UNREPAIRABLE']);
});


test('more device types (TV, audio, camera, printer) can be booked', async () => {
  for (const category of ['TELEVISION', 'AUDIO', 'CAMERA', 'PRINTER']) {
    const res = await call('POST', '/tickets', { token: deskToken, body: intake({ device: { category, brand: 'Sony', model: 'Model X' } }) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.ticket.deviceCategory, category);
  }
});

test('intake details can be edited only until the technician starts diagnosis', async () => {
  let t = await ticketFor('Edit Lock', 1);
  assert.equal(t.actions?.canEdit ?? (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body.actions.canEdit, true);
  t = await assignAccepted(t, techId, techToken);
  t = (await move(t, 'DIAGNOSING', techToken)).body;
  assert.equal(t.status, 'DIAGNOSING');
  const desk = (await call('GET', `/tickets/${t.id}`, { token: deskToken })).body;
  assert.equal(desk.actions.canEdit, false, 'no Edit button once diagnosis starts');
  const res = await call('PATCH', `/tickets/${t.id}`, { token: deskToken, body: { version: desk.version, priority: 'URGENT' } });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /locked/);
});

test('an approval request needs an estimated cost; Rs 0 is allowed', async () => {
  let t = await ticketFor('Cost Check', 2);
  t = await assignAccepted(t, techId, techToken);
  t = (await move(t, 'DIAGNOSING', techToken)).body;
  const ask = (approval) =>
    call('POST', `/tickets/${t.id}/status`, { token: techToken, body: { to: 'AWAITING_APPROVAL', version: t.version, approval } });
  let res = await ask({ title: 'Clean charging port' });
  assert.equal(res.status, 400, JSON.stringify(res.body));
  assert.ok(res.body.error.details.fields['approval.estimatedCost']);
  assert.equal((await ask({ title: 'Clean charging port', estimatedCost: -5 })).status, 400);
  assert.equal((await ask({ title: 'Clean charging port', estimatedCost: 12.5 })).status, 400);
  res = await ask({ title: 'Clean charging port', estimatedCost: 0 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.approval.estimatedCost, 0);
});

test('staff role filter: front desk only, technician only, and both are separate groups', async () => {
  const res = await call('POST', '/staff', {
    token: shop4.accessToken,
    body: { fullName: 'Both Roles', phone: `0334${run}9`, roles: ['FRONT_DESK', 'TECHNICIAN'], password: 'Temp1234' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const list = async (role) => (await call('GET', `/staff?role=${role}`, { token: shop4.accessToken })).body;
  const both = await list('BOTH');
  assert.ok(both.some((m) => m.fullName === 'Both Roles'));
  assert.ok(both.every((m) => m.roles.includes('FRONT_DESK') && m.roles.includes('TECHNICIAN')));
  const desk = await list('FRONT_DESK');
  assert.ok(desk.length > 0 && desk.every((m) => !m.roles.includes('TECHNICIAN')));
  const tech = await list('TECHNICIAN');
  assert.ok(tech.length > 0 && tech.every((m) => !m.roles.includes('FRONT_DESK')));
});
