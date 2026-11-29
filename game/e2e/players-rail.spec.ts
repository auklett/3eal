import { expect, test, type Page } from '@playwright/test';
import type { Card, ServerMsg } from '../src/shared/protocol';
import { ALICE, BOB, VIEWER, bobCards, mockConfig, mockRoomSocket, playerView, spectatorView, waitForOwnTable } from './fixtures';

const STEAL_CARD: Card = { id: 'steal-1', kind: 'action', action: 'STEAL' };

function railPanel(page: Page, playerId: string) {
  return page.locator(`#rail-player-${playerId}`);
}

function serverFrames(page: Page) {
  const frames: string[] = [];
  page.on('websocket', (webSocket) => webSocket.on('framereceived', (frame) => frames.push(frame.payload as string)));
  return frames;
}

test.describe('players rail', () => {
  test.beforeEach(async ({ page }) => {
    await mockConfig(page);
  });

  test('the viewer sees their own "You" panel in fixed seat order, and it is not interactive', async ({ page }) => {
    await mockRoomSocket(page, 'ABCD', playerView({ activePlayerId: BOB, extraPlayers: 1 }));
    await page.goto('/game/ABCD');
    await waitForOwnTable(page, /Your Table/);

    const rail = page.getByTestId('players-rail');
    await expect(rail).toBeVisible();

    // Fixed seat order: viewer first, then Bob, then Carol — the active badge
    // moves between seats but never reorders the rail.
    const panels = rail.locator('section');
    await expect(panels).toHaveCount(3);
    await expect(panels.first()).toHaveAttribute('id', `rail-player-${ALICE}`);
    await expect(panels.first()).toContainText('Alice');
    await expect(panels.first()).toContainText('You');
    await expect(panels.nth(1)).toContainText('Bob');
    await expect(panels.nth(2)).toContainText('Extra 1');
    await expect(panels.nth(1)).not.toContainText('You');
    await expect(panels.nth(2)).not.toContainText('You');

    // Not a button: no enabled buttons inside the viewer's panel, and no
    // "View Alice's table" action anywhere.
    await expect(page.getByRole('button', { name: "View Alice's table" })).toHaveCount(0);
    const viewerPanel = railPanel(page, ALICE);
    await expect(viewerPanel.locator('button:not([disabled])')).toHaveCount(0);
    await expect(viewerPanel.locator('[data-table-slot]').first()).toBeDisabled();

    // Tapping the viewer's name opens no modal.
    await viewerPanel.getByText('Alice').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the viewer is never a STEAL or REVEAL target', async ({ page }) => {
    await mockRoomSocket(page, 'ABCD', playerView({
      activePlayerId: ALICE,
      aliceHand: [STEAL_CARD],
      bobTable: bobCards.map((card) => ({ state: 'revealed' as const, card }))
    }));
    await page.goto('/game/ABCD');
    await waitForOwnTable(page, /Your Table/);

    const viewerPanel = railPanel(page, ALICE);
    const bobPanel = railPanel(page, BOB);

    // Start a targeting flow: the viewer holds STEAL and it is their turn.
    await page.getByRole('button', { name: 'Select STEAL card' }).click();
    await expect(page.getByText('1 Choose player → 2 Choose card')).toBeVisible();

    // Opponents' rail panels can be targeted (concealed slots included).
    await expect(bobPanel.locator('.ring-amber-300').first()).toBeVisible();

    // The viewer's own panel is never part of the targeting flow: no target
    // rings and every slot is disabled.
    await expect(viewerPanel.locator('.ring-amber-300')).toHaveCount(0);
    await expect(viewerPanel.locator('[data-table-slot]:not([disabled])')).toHaveCount(0);
  });

  test('a spectator sees every player panel but no "You" panel', async ({ page }) => {
    await mockRoomSocket(page, 'ABCD', spectatorView({
      viewerId: VIEWER,
      activePlayerId: BOB,
      extraPlayers: 1
    }));
    await page.goto('/game/ABCD');
    await expect(page.getByText('Request to rejoin as')).toBeVisible();

    const rail = page.getByTestId('players-rail');
    await expect(rail).toBeVisible();
    const panels = rail.locator('section');
    await expect(panels).toHaveCount(3);
    await expect(panels.first()).toContainText('Alice');
    await expect(panels.nth(1)).toContainText('Bob');
    await expect(rail.getByRole('button', { name: "View Alice's table" })).toBeVisible();
    await expect(rail.getByText('You', { exact: true })).toHaveCount(0);
  });

  test('concealed card identities stay out of the rail, the DOM, and the snapshots', async ({ page }) => {
    const received = serverFrames(page);
    const bobHidden = { id: 'bob-hidden-1', kind: 'normal', color: 'frenchBlue', number: 4, shape: 'pentagon' };
    await mockRoomSocket(page, 'ABCD', playerView({
      activePlayerId: BOB,
      bobTable: [
        { state: 'concealed', cardId: bobHidden.id },
        { state: 'revealed', card: { id: 'bob-open-1', kind: 'normal', color: 'teal', number: 1, shape: 'circle' } },
        { state: 'revealed', card: { id: 'bob-open-2', kind: 'normal', color: 'periwinkle', number: 2, shape: 'triangle' } }
      ]
    }));
    await page.goto('/game/ABCD');
    await waitForOwnTable(page, /Your Table/);

    const bobPanel = railPanel(page, BOB);
    const alicePanel = railPanel(page, ALICE);

    // Bob's concealed slot shows the generic back in the rail: no face, no
    // color, no shape, no identity anywhere in the panel.
    await expect(bobPanel.getByLabel('Concealed card')).toHaveCount(1);
    await expect(bobPanel.locator('[aria-label*="Indigo"]')).toHaveCount(0);

    // The viewer's own concealed cards appear face-down in the rail...
    await expect(alicePanel.getByLabel('Concealed card')).toHaveCount(3);
    await expect(alicePanel.locator('[aria-label*="Lavender"]')).toHaveCount(0);
    // ...while "Your Table" below shows them face-up to their owner.
    await expect(page.getByTestId('own-table-panel').locator('[aria-label*="Lavender"]')).toHaveCount(2);

    // Public snapshots name concealed slots by id only and never ship their identity.
    for (const frame of received) {
      const parsed: ServerMsg = JSON.parse(frame);
      if (parsed.t !== 'view') continue;
      const view = parsed.view;
      if (view.role !== 'player') continue;
      const bob = view.data.players.find((player) => player.id === BOB)!;
      const hidden = bob.table.find((slot) => slot.state === 'concealed' && slot.cardId === bobHidden.id);
      expect(hidden).toBeDefined();
      expect(frame).not.toContain('"color":"frenchBlue"');
      expect(frame).not.toContain('#404088');
      expect(frame).not.toContain('pentagon');
    }
  });
});

test.describe('players rail on mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await mockConfig(page);
  });

  test('the active players panel scrolls into view on first load without page scroll', async ({ page }) => {
    await mockRoomSocket(page, 'ABCD', playerView({ activePlayerId: BOB, extraPlayers: 3 }));
    await page.goto('/game/ABCD');
    await waitForOwnTable(page, /Your Table/);

    const rail = page.getByTestId('players-rail');
    await expect(rail).toBeVisible();

    await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);

    const pageWidth = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    expect(pageWidth.scrollWidth).toBeLessThanOrEqual(pageWidth.clientWidth + 1);
  });
});
