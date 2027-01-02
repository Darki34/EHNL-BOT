import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationRoleProblem } from '../src/services/applicationPanelService.js';
import { canManageAdminRoles, getAdminRoleIds } from '../src/services/adminPanelService.js';
import { ModerationService } from '../src/services/moderation/moderationService.js';

test('admin panel access supports multiple roles and legacy single-role configuration', () => {
  assert.deepEqual(getAdminRoleIds({ adminRoles: ['role-a', 'role-b', 'role-a'] }), ['role-a', 'role-b']);
  assert.deepEqual(getAdminRoleIds({ adminRole: 'legacy-role' }), ['legacy-role']);
  assert.deepEqual(getAdminRoleIds({ adminRoles: [], adminRole: null }), []);
});

test('only the server owner can manage admin panel roles', () => {
  assert.equal(canManageAdminRoles({ id: 'owner', guild: { ownerId: 'owner' } }), true);
  assert.equal(canManageAdminRoles({ id: 'admin', guild: { ownerId: 'owner' } }), false);
});

test('application roles cannot expose configured admin roles to untrusted users', () => {
  const member = {
    id: 'member',
    guild: { id: 'guild', ownerId: 'owner', members: { me: { roles: { highest: { position: 20 } } } } },
    roles: { highest: { position: 10 } },
  };
  const role = {
    id: 'protected-role',
    managed: false,
    permissions: { has: () => false },
    position: 1,
  };

  assert.match(
    applicationRoleProblem(member, role, { adminRoles: ['protected-role'], isTrusted: false }),
    /adminrol openstellen/,
  );
});

test('ban service rejects non-owner moderators before fetching or banning users', async () => {
  let targetFetched = false;
  let banCalled = false;
  const guild = {
    ownerId: 'owner',
    members: {
      fetch: async () => {
        targetFetched = true;
        return null;
      },
      ban: async () => {
        banCalled = true;
      },
    },
  };

  await assert.rejects(
    ModerationService.banUser({
      guild,
      user: { id: 'target', tag: 'target#0001' },
      moderator: { id: 'admin', user: { tag: 'admin#0001' } },
    }),
    (error) => error.userMessage === 'Alleen de eigenaar van de server kan gebruikers verbannen.',
  );

  assert.equal(targetFetched, false);
  assert.equal(banCalled, false);
});
